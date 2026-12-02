"""How every capture was processed, for filters: ``python -m portal.provenance`` writes ``<reports>/provenance.json``.

Read from the products' own attributes (calibration release and files, package, versions of the methods) and ``state.json`` (masking). Each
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

FILE, VERSION = "provenance.json", 1
FIELDS = {"calibration": "Calibration release", "radiometric": "Radiometric file", "spectral": "Spectral file", "smile": "Smile file", "destriping": "Destriping file",
          "package": "hypso-package", "ocsmart": "OC-SMART", "dps": "DPS", "machi": "MACHI", "polymer": "POLYMER", "acolite": "ACOLITE", "masking": "Masking", "georeferencing": "Georeferencing", "format": "Product format",
          "profile": "Profile", "processed": "Processed on"}
METHODS = ("ocsmart", "dps", "machi", "polymer", "acolite")


def _text(value) -> str:
    return "" if value is None else str(value).strip()


def of_files(folder: Path, files) -> dict:
    """files: (name, release, whether to open it) of the NetCDF products of a capture. One file of each method is enough."""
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
                out[tool].add(f"{version}{f' ({commit})' if commit and commit not in version else ''}{', modified' if attribute('ac_git_dirty') == 'true' else ''}{'; ' + ', '.join(parts) if parts else ''}")
            if attribute("product_format_version"):
                out["format"].add(attribute("product_format_version"))
    return out


def of_capture(folder: Path, files, created: str) -> dict:
    folder = Path(folder)
    out = of_files(folder, files)
    if folder.parent.name == "captures":
        out["profile"].add(folder.parent.parent.name)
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


def update(catalog: Path, reports: Path) -> tuple[int, int]:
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
            out[capture] = {"mark": mark, "values": of_capture(Path(folder), files, created), "files": created_of(record)}
            made += 1
        except (OSError, ValueError, KeyError) as error:
            print(f"{capture}: {type(error).__name__}: {error}", flush=True)
    db.close()
    path.parent.mkdir(parents=True, exist_ok=True)
    new = path.with_name(f".{FILE}.{os.getpid()}")
    new.write_text(json.dumps({"version": VERSION, "fields": FIELDS, "captures": out}))
    new.replace(path)
    return made, kept


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=Path("~/HYPSO/catalog"))
    parser.add_argument("--reports", type=Path, default=Path("~/HYPSO/reports"))
    args = parser.parse_args(argv)
    made, kept = update(args.catalog.expanduser(), args.reports.expanduser())
    print(f"provenance of {made} captures read, {kept} there")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
