"""How every capture was processed, for filters: ``python -m portal.provenance`` writes ``<reports>/provenance.json``.

Read from the products' own attributes (calibration release and files, package, versions of the methods) and ``state.json`` (masking).
Each AC product also gets a release tag ("POLYMER 2026.12"): the names of the checkouts of the methods are in a YAML file
(``--releases``, else $HYPSO_AC_RELEASES, else ``ac_releases.yaml`` next to the reports folder), ``{method: {commit: {tag, note}}}``
with the commit's first 8 characters; DPS and MACHI take the hypso-package version. A checkout without a name: "untagged <commit>". Each
field has a list of values, because products of one capture can differ (OC-SMART uses another spectral calibration than the others). A
capture is read again only when its products changed. Only reads the library.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sqlite3
from pathlib import Path

import netCDF4
from portal.common import config
from portal.common.paths import library_of

FILE, VERSION = "provenance.json", 3   # 3: AC ancillary data of every method (ACOLITE from its L2R)
FIELDS = {"calibration": "Calibration release", "radiometric": "Radiometric file", "spectral": "Spectral file", "smile": "Smile file", "destriping": "Destriping file",
          "package": "HYPSO package", "ocsmart": "OC-SMART", "dps": "DPS", "machi": "MACHI", "srem": "SREM", "polymer": "POLYMER", "acolite": "ACOLITE", "toybox": "Toybox", "ancillary": "AC ancillary data", "masking": "Masking", "georeferencing": "Georeferencing", "format": "Product format",
          "profile": "Profile", "processed": "Processed on", "release": "AC release"}
METHODS = ("ocsmart", "dps", "machi", "srem", "polymer", "acolite", "toybox")
NAMES = {"ocsmart": "OC-SMART", "dps": "DPS", "machi": "MACHI", "srem": "SREM", "polymer": "POLYMER", "acolite": "ACOLITE", "toybox": "Toybox"}


def _text(value) -> str:
    return "" if value is None else str(value).strip()


def release_of(tool: str, version: str, names: dict) -> str:
    """The release tag of an AC product: "POLYMER 2026.12", "DPS 26.12.0", "ACOLITE untagged (15d17319)"."""
    commit = re.search(r"\(([0-9a-f]{8})\)", version)
    named = (names.get(tool) or {}).get(commit[1]) if commit else None
    tag = (named.get("tag") if isinstance(named, dict) else named) if named else None
    if not tag and tool in ("dps", "machi", "srem"):              # the hypso package's own corrections
        package = re.search(r"hypso (\S+)", version)
        tag = package[1] if package else None
    if not tag:
        tag = f"untagged ({commit[1]})" if commit else f"untagged ({version[:24]})" if version else "untagged"
    return f"{NAMES.get(tool, tool)} {tag}{' (modified)' if 'modified' in version else ''}"


def load_releases(path) -> dict:
    try:
        import yaml
        data = yaml.safe_load(Path(path).expanduser().read_text()) if path else None
    except (OSError, ValueError, ImportError):
        return {}
    return {k: {str(c): v for c, v in (m or {}).items()} for k, m in (data or {}).items() if isinstance(m, dict)}


def of_files(folder: Path, files, tools: dict | None = None) -> dict:
    """files: (name, release, whether to open it) of the NetCDF products of a capture. One file of each method is enough.
    tools: filled with {file: [method, version]} of the AC products read."""
    out: dict[str, set] = {k: set() for k in FIELDS}
    for name, release, read in files:
        if release:
            out["calibration"].add(release)
        if not read:
            continue
        with netCDF4.Dataset(folder / name) as ds:
            attribute = lambda k: _text(getattr(ds, k, ""))  # noqa: E731
            for field in ("radiometric", "spectral", "smile", "destriping"):
                file = attribute(f"{field}_file")
                if file:
                    out[field].add("none" if file.lower() == "none" else file)
            package = re.search(r"hypso-package (\S+) \(git ([0-9a-f]+)\)", attribute("history"))
            if package:
                out["package"].add(f"{package[1]} ({package[2][:8]})")
            tool = attribute("ac_tool")
            if tool in METHODS:
                version, commit = attribute("ac_version"), attribute("ac_git_commit")[:8]
                parts = [f"{p} {attribute(f'ac_{p}_git_commit')[:8]}" for p in ("eoread", "eotools", "core") if attribute(f"ac_{p}_git_commit")]   # POLYMER's other checkouts
                text = f"{version}{f' ({commit})' if commit and commit not in version else ''}{', modified' if attribute('ac_git_dirty') == 'true' else ''}{'; ' + ', '.join(parts) if parts else ''}"
                out[tool].add(text)
                ancillary = attribute("ac_ancillary") or (acolite_l2r_ancillary(folder) if tool == "acolite" else "")
                if ancillary:                                   # where the ozone, water vapour, pressure and wind came from
                    out["ancillary"].add(f"{NAMES[tool]}: " + ancillary_short(ancillary))
                if tools is not None:
                    tools[name] = [tool, text]
            if attribute("product_format_version"):
                out["format"].add(attribute("product_format_version"))
    return out


def ancillary_short(text: str) -> str:
    """ac_ancillary (hypso-package: "<source>; <details>", "none: ...", "unknown: ...") as a provenance value."""
    if text.startswith("none"):
        return "none, fixed values"
    if text.startswith("unknown"):
        return "unknown"
    return text.split(";")[0].split(" + OMI")[0].replace(" (ACOLITE)", "").replace(" (OC-SMART)", "").replace(" (POLYMER)", "").strip()


def acolite_l2r_ancillary(folder: Path) -> str:
    """For ACOLITE files made before hypso-package wrote ac_ancillary: the values in the L2R kept in work/ (AERONET-OC
    captures and older runs). ACOLITE's defaults (ozone 0.3 cm-atm, water vapour 1.5 g cm-2) mean it had no ancillary
    data (2026-12-15: no Earthdata login found). "" without an L2R."""
    found = sorted(Path(folder).glob("work/acolite*/acolite/*_L2R.nc"))
    if not found:
        return ""
    try:
        with netCDF4.Dataset(found[0]) as ds:
            uoz, uwv = float(ds.uoz), float(ds.uwv)
            defaults = float(getattr(ds, "uoz_default", 0.3)), float(getattr(ds, "uwv_default", 1.5))
    except (OSError, AttributeError, TypeError, ValueError):
        return ""
    return "none: ACOLITE defaults" if (uoz, uwv) == defaults else "GMAO"


def of_capture(folder: Path, files, created: str, tools: dict | None = None) -> dict:
    folder = Path(folder)
    out = of_files(folder, files, tools)
    if library_of(folder) is not None:
        out["profile"].add(library_of(folder))
    if created:
        out["processed"].add(created[:10])
    try:
        for step in json.loads((folder / "state.json").read_text()).values():
            settings = step.get("settings") if isinstance(step, dict) else None
            if isinstance(settings, dict) and "masked" in settings:
                out["masking"].add(", ".join(settings.get("mask_flags") or []) or "none" if settings["masked"] else "none")
    except (OSError, ValueError):
        pass
    try:
        georef = json.loads((folder / "capture.json").read_text())["properties"].get("hypso:georeferencing")
        out["georeferencing"].add(_text(georef)) if georef else None
    except (OSError, ValueError, KeyError):
        pass
    return {k: sorted(v) for k, v in out.items() if v}


def created_of(assets: dict) -> dict:
    """When each file was made: {file: "YYYY-MM-DDTHH:MM:SSZ"}, from capture.json."""
    return {name: str(a["created"]) for name, a in assets.items() if isinstance(a, dict) and a.get("created")}


def tag(entry: dict, names: dict) -> None:
    """The release tags of a capture's AC products, from the names of now: per file, and as the field "release"."""
    entry["releases"] = {f: release_of(t, v, names) for f, (t, v) in (entry.get("tools") or {}).items()}
    entry["values"]["release"] = sorted(set(entry["releases"].values()))
    if not entry["values"]["release"]:
        del entry["values"]["release"]


def update(catalog: Path, reports: Path, releases=None) -> tuple[int, int]:
    names = load_releases(releases if releases is not None else os.environ.get("HYPSO_AC_RELEASES") or Path(reports).parent / "ac_releases.yaml")
    path = Path(reports) / FILE
    try:
        known = json.loads(path.read_text())
        known = known["captures"] if known.get("version") == VERSION else {}
    except (OSError, ValueError, KeyError):
        known = {}
    db = sqlite3.connect(f"file:{Path(catalog) / 'catalog.sqlite'}?mode=ro", uri=True)
    out, made, kept = {}, 0, 0
    for capture, folder in db.execute("SELECT DISTINCT d.capture, d.folder FROM dataset_captures d JOIN products p ON p.folder = d.folder AND p.level = 'L1C'").fetchall():
        products = db.execute("SELECT file, level, grp, label, size, sha256 FROM products WHERE folder = ? AND file LIKE '%.nc' ORDER BY file", (folder,)).fetchall()
        mark = hashlib.sha256(json.dumps(products).encode()).hexdigest()[:16]
        if known.get(capture, {}).get("mark") == mark:
            out[capture], kept = known[capture], kept + 1
            if "files" not in out[capture]:                     # made before the dates of the files were kept: only capture.json is read
                try:
                    out[capture]["files"] = created_of(json.loads((Path(folder) / "capture.json").read_text())["assets"])
                except (OSError, ValueError, KeyError):
                    out[capture]["files"] = {}
            continue
        if (Path(folder) / ".lock").exists():
            continue
        try:
            record = json.loads((Path(folder) / "capture.json").read_text())["assets"]
            files = [(p[0], (record.get(p[0]) or {}).get("release"), (p[1] == "L1C" and not p[3]) or (p[1] == "L2A" and p[2] in ("RRS", "RHOS"))) for p in products if p[1] != "L1A"]
            created = max((a.get("created") or "" for a in record.values()), default="")
            tools = {}
            out[capture] = {"mark": mark, "values": of_capture(Path(folder), files, created, tools), "files": created_of(record), "tools": tools}
            made += 1
        except (OSError, ValueError, KeyError) as error:
            print(f"{capture}: {type(error).__name__}: {error}", flush=True)
    db.close()
    for entry in out.values():
        tag(entry, names)
    path.parent.mkdir(parents=True, exist_ok=True)
    new = path.with_name(f".{FILE}.{os.getpid()}")
    new.write_text(json.dumps({"version": VERSION, "fields": FIELDS, "captures": out}))
    new.replace(path)
    return made, kept


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--releases", type=Path, help="the names of the AC checkouts (YAML); else $HYPSO_AC_RELEASES, else ac_releases.yaml next to the reports")
    args = parser.parse_args(argv)
    made, kept = update(args.catalog.expanduser(), args.reports.expanduser(), args.releases)
    print(f"provenance of {made} captures read, {kept} there")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
