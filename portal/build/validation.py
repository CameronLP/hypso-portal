"""Validation against in-situ measurements (TODO 174): ``python -m portal.build.validation`` keeps the portal's own matchup
table and its statistics up to date.

The matchups are hypso-calval's (``match_capture``: the same windows, sites, time limits and HYPERNETS handling as the
cal/val datasets), made with the portal's own calval configuration (``<hypso-prod>/datasets/portal_matchups/calval.yaml``,
or ``HYPSO_PORTAL_MATCHUPS``) into its own folder: a table of its own, apart from the analysis datasets'. Which methods
are compared is that configuration's profile (OC-SMART and toybox; others when added there); PACE OCI and OLCI only when
it enables them, their own products at the same matchups (their files: the shared folder; ``--satellites N``, the worker's
nightly job, searches and downloads them for matched captures that lack them, then matches those again).
The pairing, filters and statistics are hypso-analysis's (``data.pairs`` with its default filters,
``statistics.metrics_by_band`` and ``by_site``), against AERONET-OC and against WATERHYPERNET.

Every library capture whose target has a site is matched once, and again when its L2A files change (``done.json`` in the
table's folder keeps each capture's files and why it has no matchup, when it has none). AERONET-OC's answers are kept
(hypso-calval's cache, ``<shared>/aeronet``), also its "no data" ones: a capture matched before its day was published is
matched again with ``--capture NAME --fresh`` (asks AERONET-OC again), which a capture's In-situ matchups part offers to
admins and the permission insitu (the worker runs it). Then the tables (``tables/``: CSV, Parquet, SQLite) and the website's files:
``<reports>/validation.json`` (statistics and every pair) and ``<reports>/validation/<capture>.json`` (its spectra),
and per network hypso-analysis' report (``make_report``: the papers' figures and tables, MdSA, bias, pooled scatter,
errors, residuals, sites) in ``<reports>/validation/report/<network>/`` (figures/, tables/, index.json for the website),
and from it ``<reports>/validation/satellites.json``: HYPSO against PACE OCI and OLCI at their own bands (never scored
against the in-situ data).

Each HYPSO satellite is validated on its own (``HYPSO_SATELLITES``), never pooled: the files above are HYPSO-2's, and
HYPSO-1's are the same in ``<reports>/validation/hypso1/`` (validation.json, report/<network>/, satellites.json), made
from its captures' rows of the table. A capture's own files and the whole table to download are shared.
"""
from __future__ import annotations

import argparse
import fcntl
import json
import logging
import math
import os
import shutil
import time
from dataclasses import asdict
from pathlib import Path

from portal.common import config as portal_config

logger = logging.getLogger("portal.validation")

FILE, FOLDER = "validation.json", "validation"
#: Each HYPSO satellite is validated on its own, never pooled with the other (the user, 2026-12-30: "Validation page for
#: HYPSO-1"): its own overview, report and Satellites view. HYPSO-2 in <reports>/validation.json and <reports>/validation/
#: (report/<network>/, satellites.json) as before; the others the same way in <reports>/validation/<folder>/ (validation.json,
#: report/<network>/, satellites.json). Each capture's own files stay <reports>/validation/<capture>.*, whatever its
#: satellite, and the whole table to download holds both (its satellite column).
HYPSO_SATELLITES = {"HYPSO-2": "", "HYPSO-1": "hypso1"}
FIRST = next(iter(HYPSO_SATELLITES))
REFERENCES = {"aeronet_oc": "AERONET-OC", "hypernets": "WATERHYPERNET"}
#: networks whose own values the website shows (charts, statistics, tables) but never gives as files: WATERHYPERNET shares its
#: data under CC BY-ND, which allows no changed copies (ours are normalised and resampled), and only with registered users (the
#: user, 2026-12-26). Left out of the whole table's and each capture's spectra files and out of the report's pair tables; the
#: website says where to get them. Its matchup rows stay: times, geometry and checks, no reflectance.
NO_FILES = ("hypernets",)
#: the report's tables that hold the in-situ values pair by pair (under report/<network>/), left out for NO_FILES networks
PAIR_TABLES = ("tables/pairs.csv", "hyperspectral/tables/pairs_bands.csv", "hyperspectral/tables/pairs_hyperspectral.csv")
N_BOOT = 1000                                    # bootstrap draws of the 95 % intervals (hypso-analysis' default is 10000)
SATELLITE_AGAIN_DAYS = 2                         # a matched capture without all of the other satellites: searched again after so many days
SATELLITE_TRIES = 5                              # at most so many times (PACE OCI and OLCI publish within days of the overpass)


def config_path() -> Path:
    return Path(os.environ.get("HYPSO_PORTAL_MATCHUPS") or portal_config.tree() / "datasets" / "portal_matchups" / "calval.yaml").expanduser()


def load(path: Path | None = None):
    """(calval Config, its sites)."""
    from hypso_calval.aeronet import load_sites
    from hypso_calval.config import load_config
    config = load_config(path or config_path())
    return config, load_sites(config.sites, network=None)


def _signature(files) -> str:
    return ";".join(f"{p.name}:{p.stat().st_mtime_ns}" for p, _ in files)


def candidates(config, sites, names=None) -> dict:
    """{capture: (folder, signature of its L2A files)} of the library captures at a site that have the profile's L2A files."""
    from hypso_calval.aeronet import sites_for_target
    from hypso_calval.matchups import l2a_files
    from hypso_workflow.layout import capture_dirs
    wanted = set(names) if names else None
    out = {}
    for folder in capture_dirs(config.captures_dir):
        name = folder.name
        if (wanted is not None and name not in wanted) or not sites_for_target(name.rsplit("_", 1)[0], sites):
            continue
        files = l2a_files(folder, config)
        if files:
            out[name] = (folder, _signature(files))
    return out


def _read(path: Path, default):
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return default


def _write(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.part")
    tmp.write_text(json.dumps(data, separators=(",", ":"), allow_nan=False))
    os.replace(tmp, path)


def match(config, sites, names=None, most: int = 0, force: bool = False, fresh: bool = False) -> list[str]:
    """Matchups of the captures not matched yet or whose L2A files changed (all of them: ``force``; ``fresh``: also
    AERONET-OC asked again instead of its kept answers); returns the ones done."""
    from hypso_calval.matchups import match_capture
    done_file = config.data_dir / "done.json"
    done = _read(done_file, {})
    found = candidates(config, sites, names)
    todo = sorted(n for n, (_, sig) in found.items() if force or fresh or done.get(n, {}).get("files") != sig)
    if most:
        todo = todo[:most]
    made = []
    for i, name in enumerate(todo, 1):
        folder, sig = found[name]
        start = time.time()
        try:
            out = match_capture(folder, config, sites, use_cache=not fresh)
            status, note, notes = out.get("status", "?"), out.get("reason", ""), out.get("notes") or {}
        except Exception as error:                         # noqa: BLE001: one capture's failure must not stop the others
            logger.exception("%s: matchups failed", name)
            status, note, notes = "failed", str(error)[:300], {}
        old = done.get(name, {})
        done[name] = {"files": sig, "status": status, "note": note, "notes": notes, "time_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                      **({"satellites": old["satellites"]} if old.get("satellites") and old.get("files") == sig else {})}   # its searches count on
        made.append(name)
        logger.info("%d/%d %s: %s (%.0f s)", i, len(todo), name, status, time.time() - start)
        if i % 10 == 0:
            _write(done_file, done)
    if not names:                                          # gone from the library, from every site or without the files
        for name in set(done) - set(found):
            done.pop(name, None)
            made.append(name)
    if made:
        _write(done_file, done)
    return made


def _matched_sites(entry: dict) -> list[str]:
    """The sites a capture has an in-situ matchup at (from its notes: "<network> matchup, ...")."""
    return [k for k, v in (entry.get("notes") or {}).items() if ":" not in k and " matchup," in v] if entry.get("status") == "done" else []


def lacking(config, entry: dict) -> bool:
    """A matched capture without every other satellite the configuration enables: no PACE OCI window, or OLCI from one
    platform or none, at one of its sites (the window may be missing for want of a file, or for clouds: a search tells)."""
    notes = [entry["notes"][k] for k in _matched_sites(entry)]
    return (config.pace.enabled and any(", PACE OCI" not in n for n in notes)) or (config.olci.enabled and any("OLCI S3A+S3B" not in n for n in notes))


def wanting(config, done: dict, now: float | None = None) -> list[str]:
    """The matched captures whose other satellites are to be searched now: lacking one, never searched or last searched
    SATELLITE_AGAIN_DAYS ago, fewer than SATELLITE_TRIES times; the newest first."""
    now = time.time() if now is None else now
    due = lambda e: (e.get("satellites") or {}).get("tries", 0) < SATELLITE_TRIES and (e.get("satellites") or {}).get("time", 0) <= now - SATELLITE_AGAIN_DAYS * 86400  # noqa: E731
    return sorted((n for n, e in done.items() if lacking(config, e) and due(e)), key=lambda n: n.rsplit("_", 1)[-1], reverse=True)


def fetch(config, sites, most: int = 0, now: float | None = None) -> list[str]:
    """The other satellites' files of the matched captures that lack them (``wanting``, at most ``most``): PACE OCI L2
    AOP granules (NASA's CMR, earthaccess) and the files of OLCI L2 WFR products that a window reads (Copernicus Data
    Space), around each matched site and the capture's time (the window of the configuration, as ``hypso-calval
    pace/olci``), into the shared folders the cal/val datasets use too (nothing twice). Only for matchups: never for a
    capture without one. Returns the captures that got new files (to be matched again); every capture searched counts
    a try, in done.json."""
    from hypso_workflow.captures import NAME
    import pandas as pd
    if not (config.pace.enabled or config.olci.enabled):
        return []
    now = time.time() if now is None else now
    done_file = config.data_dir / "done.json"
    done = _read(done_file, {})
    todo = wanting(config, done, now)[:most or None]
    places = {s["name"]: s for s in sites}
    got = []
    for name in todo:
        entry, new, errors = done[name], 0, []
        when = pd.to_datetime(NAME.match(name)["time"], format="%Y-%m-%dT%H-%M-%SZ", utc=True)
        for site in (places[k] for k in _matched_sites(entry) if k in places):
            lat, lon = float(site["latitude"]), float(site["longitude"])
            if config.pace.enabled:
                try:
                    from hypso_calval import pace
                    results = pace.search(lat, lon, when, config.pace.window_minutes)
                    missing = [r for r in results if not (config.pace_dir / pace.result_name(r)).is_file()]
                    if missing:
                        pace.download(missing, config.pace_dir)
                        new += sum((config.pace_dir / pace.result_name(r)).is_file() for r in missing)
                except Exception as error:                 # noqa: BLE001: one capture's failure must not stop the others
                    errors.append(f"{site['name']} PACE OCI: {str(error)[:200]}")
            if config.olci.enabled:
                try:
                    from hypso_calval import olci
                    products = olci.search(lat, lon, when, config.olci.window_minutes)
                    missing = [p for p in products if olci.missing_files(config.olci_dir / p.name, p.kind) or not (config.olci_dir / p.name / ".complete").is_file()]
                    if missing:
                        olci.download(missing, config.olci_dir)
                        new += len(missing)
                except Exception as error:                 # noqa: BLE001
                    errors.append(f"{site['name']} OLCI: {str(error)[:200]}")
        tries = (entry.get("satellites") or {}).get("tries", 0) + 1
        entry["satellites"] = {"time": now, "tries": tries, "new": new, **({"errors": errors} if errors else {})}
        logger.info("%s: %d new PACE OCI and OLCI files (search %d of %d)%s", name, new, tries, SATELLITE_TRIES, f"; {'; '.join(errors)}" if errors else "")
        if new:
            got.append(name)
        _write(done_file, done)
    return got


def _number(x, digits: int = 6):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) or math.isinf(x) else float(f"{x:.{digits}g}")


def _records(frame, digits: int = 6) -> list[dict]:
    rows = []
    for row in frame.to_dict("records"):
        rows.append({k: (_number(v, digits) if isinstance(v, float) else (v.item() if hasattr(v, "item") else v)) for k, v in row.items()})
    return rows


def _releases(tables) -> dict:
    """One release per HYPSO method, the one most of its matchups have (hypso-analysis wants one)."""
    m = tables.matchups
    h = m[(m["source"] == "hypso") & (m["window"] == "calval")]
    return {method: str(g["release"].value_counts().index[0]) for method, g in h.groupby("ac_method")} if len(h) else {}


def _ordered(found, config) -> list[str]:
    """The methods in the pairs, HYPSO's in the profile's order (the other satellites are never scored against the
    in-situ references; ``statistics`` leaves them out)."""
    from hypso_calval_analysis import data
    order = [m.method for m in config.processing.methods] + list(data.ORDER)
    return [m for m in dict.fromkeys(order) if m in found] + sorted(set(found) - set(order))


def looked(config) -> dict:
    """{capture: {"time": when last looked, "notes": {site: why there is no matchup}}} of the captures at a site without
    one (the In-situ matchups part of a capture says why and offers to look again)."""
    out = {}
    for name, d in _read(config.data_dir / "done.json", {}).items():
        if d.get("status") != "done":
            notes = {k: v for k, v in (d.get("notes") or {}).items() if ":" not in k} or ({"": d["note"]} if d.get("note") else {})
            out[name] = {"time": d.get("time_utc", ""), "notes": notes}
    return out


def aeronet_pis(cache_dir, name: str) -> list[str]:
    """The principal investigators of an AERONET-OC site, as its newest downloaded file names them ("Contact:
    PI=Hui_Feng_and_Heidi_M._Sosik; PI Email=..."), for the Cite page; never the e-mail. [] when no file names them."""
    for path in sorted(Path(cache_dir).glob(f"{name}_[0-9][0-9][0-9][0-9]-*_lev*.csv"), reverse=True):
        try:
            with open(path, errors="replace") as f:
                head = [next(f, "") for _ in range(8)]
        except OSError:
            continue
        for line in head:
            if line.startswith("Contact: PI="):
                names = line[len("Contact: PI="):].split(";")[0].strip()
                return [n.replace("_", " ").strip() for n in names.split("_and_") if n.strip()]
    return []


def site_pis(config, site: dict) -> list[str]:
    """A site's PIs: its sites file's ``pi`` (WATERHYPERNET), else the AERONET-OC files'."""
    if site.get("pi"):
        return [site["pi"]] if isinstance(site["pi"], str) else list(site["pi"])
    return aeronet_pis(config.aeronet_cache_dir, site.get("aoc_name") or site["name"]) if site["network"] == "aeronet_oc" else []


def view_dir(reports: Path, satellite: str = FIRST) -> Path:
    """Where a HYPSO satellite's report/ and satellites.json are: <reports>/validation/, or its folder in it."""
    folder = HYPSO_SATELLITES[satellite]
    return Path(reports) / FOLDER / folder if folder else Path(reports) / FOLDER


def overview_path(reports: Path, satellite: str = FIRST) -> Path:
    """A HYPSO satellite's overview: <reports>/validation.json (HYPSO-2), else validation.json in its folder."""
    return view_dir(reports, satellite) / FILE if HYPSO_SATELLITES[satellite] else Path(reports) / FILE


def satellite_of(matchups) -> dict:
    """{capture: its HYPSO satellite} from its HYPSO rows: hypso-calval's ``satellite`` column, else the L2A file's name
    (HYPSO1_HSI..., HYPSO2_HSI...). A capture neither says is HYPSO-2's (``subset``)."""
    h = matchups[matchups["source"] == "hypso"]
    out = {}
    for r in h.to_dict("records"):
        sat = r.get("satellite")
        if sat not in HYPSO_SATELLITES:
            name = str(r.get("file") or "").rsplit("/", 1)[-1]
            sat = "HYPSO-1" if name.startswith("HYPSO1") else "HYPSO-2" if name.startswith("HYPSO2") else None
        if sat:
            out.setdefault(r["capture"], sat)
    return out


def subset(tables, satellite: str = FIRST):
    """The rows of one HYPSO satellite's captures (all their sources: in-situ, HYPSO, the other satellites)."""
    from dataclasses import replace
    sats = satellite_of(tables.matchups)
    keep = {c for c in set(tables.matchups["capture"]) if sats.get(c, FIRST) == satellite}
    return replace(tables, matchups=tables.matchups[tables.matchups["capture"].isin(keep)],
                   spectra=tables.spectra[tables.spectra["capture"].isin(keep)])


def read_tables(config):
    """The tables from every capture's matchups (CSV, Parquet, the SQLite index), read as hypso-analysis does; None
    when there is no matchup."""
    import pandas as pd
    from hypso_calval.tables import combine, write_index, write_parquet
    from hypso_calval_analysis import data
    matchups_csv, spectra_csv = combine(config.outputs_root, config.tables_dir)
    if matchups_csv.stat().st_size <= 1:
        return None
    spectra = pd.read_csv(spectra_csv, low_memory=False)
    matchups = pd.read_csv(matchups_csv, low_memory=False)
    write_parquet(matchups, spectra, config.tables_dir)
    write_index(matchups, spectra, config.tables_dir / "matchups.sqlite")
    return data.Tables.read(config.tables_dir)


def satellite_tables(config, tables, satellite: str = FIRST) -> Path:
    """A folder with one HYPSO satellite's rows of the table (matchups.csv, spectra.csv), for hypso-analysis' report:
    the table's own folder when every capture is that satellite's, else <data>/by_satellite/<satellite>/."""
    if tables is None or set(satellite_of(tables.matchups).values()) <= {satellite}:
        return config.tables_dir
    part = subset(tables, satellite)
    folder = config.data_dir / "by_satellite" / satellite
    folder.mkdir(parents=True, exist_ok=True)
    for name, frame in (("matchups.csv", part.matchups), ("spectra.csv", part.spectra)):
        frame.to_csv(folder / f".{name}.part", index=False)
        os.replace(folder / f".{name}.part", folder / name)
    return folder


def statistics(config, sites, satellite: str = FIRST, tables=None) -> dict:
    """The website's overview of one HYPSO satellite (statistics and pairs), from ``tables`` (``read_tables``; read here
    when not given)."""
    import pandas as pd
    from hypso_calval_analysis import data, statistics as stats
    out = {"built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "hypso": satellite, "references": {}, "sites": {}, "captures": [], "unmatched": looked(config),
           "settings": {"box_size": config.matchups.box_size, "max_time_diff_min": config.matchups.max_time_diff_min,
                        "hypernets_max_time_diff_min": config.hypernets.max_time_diff_min, "min_percent_valid": config.matchups.min_percent_valid,
                        "aeronet_sza_max": config.matchups.aeronet_sza_max, "window": "calval", "filters": asdict(data.Filters()), "bootstrap": N_BOOT,
                        "methods": [m.method for m in config.processing.methods], "pace": config.pace.enabled, "olci": config.olci.enabled}}
    for site in sites:
        out["sites"][site["name"]] = {"network": site["network"], "latitude": _number(site["latitude"]), "longitude": _number(site["longitude"]),
                                      "aoc_name": site.get("aoc_name") or site["name"], "matchups": 0, "pi": site_pis(config, site)}
    tables = read_tables(config) if tables is None else tables
    if tables is None:
        return out
    tables = subset(tables, satellite)
    releases = _releases(tables)
    out["releases"] = releases
    out["captures"] = sorted(set(tables.matchups.loc[tables.matchups["source"].isin(list(REFERENCES)), "capture"]))
    # the years of the operational products' windows at these matchups, for their notices on the Cite page (Copernicus: "[Year]")
    shown = tables.matchups[tables.matchups["source"].isin(data.SATELLITES) & tables.matchups["capture"].isin(out["captures"])]
    out["operational"] = {source: sorted({str(t)[:4] for t in g["time_utc"].dropna()}) for source, g in shown.groupby("source")} if "time_utc" in shown else {}
    for reference, label in REFERENCES.items():
        refs = tables.matchups[tables.matchups["source"] == reference]
        if refs.empty:
            continue
        for site, n in refs.groupby("site")["matchup_id"].nunique().items():
            if site in out["sites"]:
                out["sites"][site]["matchups"] += int(n)
        pairs = data.pairs(tables, release=releases, reference=reference)
        pairs = pairs[~pairs["method"].isin(data.SATELLITES)]   # only HYPSO is validated: PACE OCI and OLCI have their own (2026-12-25)
        if pairs.empty:
            continue
        kept = pairs[pairs["filtered"] == ""].dropna(subset=["ref", "sat"])
        metrics = stats.metrics_by_band(kept, n_boot=N_BOOT) if len(kept) else pd.DataFrame()
        by_site = stats.by_site(kept) if len(kept) else pd.DataFrame()
        per_site = {site: _records(stats.metrics_by_band(g, n_boot=N_BOOT)) for site, g in kept.groupby("site")} if len(kept) else {}
        listed = pairs[pairs["ref"].notna()]
        out["references"][reference] = {
            "label": label, "methods": _ordered(set(pairs["method"]), config), "bands": sorted(int(b) for b in set(pairs["band"])),
            "matchups": int(refs["matchup_id"].nunique()),
            "metrics": _records(metrics), "by_site": _records(by_site), "site_metrics": per_site,
            # one row per matchup, method and band: [matchup, capture, site, time, method, band, ref, sat, filtered]
            "pairs": [[r.matchup_id, r.capture, r.site, str(r.hypso_time_utc)[:19], r.method, int(r.band), _number(r.ref), _number(r.sat), r.filtered or ""]
                      for r in listed.itertuples()]}
    return out


PNG_DPI = 200                                    # hypso-analysis' plots.save


def png_inches(path: Path) -> float:
    """A PNG's width in inches (its IHDR width at PNG_DPI): the website shows each figure at about its size."""
    with open(path, "rb") as f:
        head = f.read(24)
    return round(int.from_bytes(head[16:20], "big") / PNG_DPI, 2) if head[:8] == b"\x89PNG\r\n\x1a\n" else 0.0


ANALYSIS_TABLES = ("metrics_by_band", "summary", "error_metrics", "counts", "by_site", "retrieval", "by_solar_zenith", "by_aod",
                   "by_owt", "owt_sites", "owt_agreement")
#: HYPSO against the operational satellites at each satellite's own bands (hypso-analysis' report, PR #22): HYPSO's
#: spectrum convolved to the satellite's band responses, the satellite's level-2 Rrs as delivered; never a validation of
#: the satellite. (sensor, its name, the report's table prefix, its figure)
SATELLITE_PARTS = (("pace_oci", "PACE OCI", "hyperspectral", "hyperspectral_pace"),
                   ("s3a_olci", "Sentinel-3A OLCI", "bands_s3a_olci", "bands_s3a_olci"),
                   ("s3b_olci", "Sentinel-3B OLCI", "bands_s3b_olci", "bands_s3b_olci"))
#: their figures: in the Satellites view (satellites.json), not in each network's report
SATELLITE_FIGURES = {figure for *_, figure in SATELLITE_PARTS}
#: Only HYPSO is compared with WATERHYPERNET: never WATERHYPERNET against AERONET-OC (2026-12-26, by decision of the author)
HYPER_FIGURES = ("ratio_vs_wavelength", "spectra", "scatter_bands", "foq_factor")


def _figures(folder: Path) -> list[dict]:
    return [{"name": f.stem, "inches": png_inches(f), "caption": (f.with_suffix(".txt").read_text().strip() if f.with_suffix(".txt").is_file() else "")}
            for f in sorted(folder.glob("*.png"))]


def hyperspectral(config, part: Path, tables_dir: Path | None = None) -> dict | None:
    """HYPSO against WATERHYPERNET on HYPSO's own bands (hypso-analysis' hypernets module) into ``part``/hyperspectral:
    the summary figures, MdSA and bias per HYPSO band, one figure per matchup. None when the module is not there."""
    try:
        from hypso_calval_analysis import hypernets
    except ImportError:
        return None
    import pandas as pd
    out = part / "hyperspectral"
    shutil.rmtree(out, ignore_errors=True)           # made afresh: no figure or table of an earlier version stays behind
    if not hypernets.make_all(tables_dir or config.tables_dir, out, "calval", name="portal"):
        return None
    csv = out / "tables" / "metrics_hyperspectral.csv"
    return {"figures": [f for f in _figures(out / "figures") if f["name"] in HYPER_FIGURES],
            "metrics": _records(pd.read_csv(csv), 4) if csv.is_file() and csv.stat().st_size > 1 else [],
            "matchups": sorted(f.stem for f in (out / "figures" / "matchups").glob("*.png")),
            "files": sorted(f.name for f in (out / "tables").glob("*.csv"))}


def satellites(folder: Path) -> list[dict]:
    """HYPSO against PACE OCI and Sentinel-3A/B OLCI at each satellite's bands, from the tables of a hypso-analysis report
    in ``folder``: per method the spectral angle and the ratio per range (summary), the ratio per band with quartiles
    (ratios), and the same at the top of the atmosphere where the report has it (toa); only the satellites with pairs."""
    import pandas as pd
    out = []
    for sensor, name, prefix, figure in SATELLITE_PARTS:
        read = {}
        for key, stem in (("summary", f"{prefix}_summary"), ("ratios", f"{prefix}_ratios"), ("toa", f"toa_{prefix}_ratios")):
            csv = folder / "tables" / f"{stem}.csv"
            frame = pd.read_csv(csv) if csv.is_file() and csv.stat().st_size > 1 else pd.DataFrame()
            read[key] = _records(frame, 4) if len(frame) else []
        if not read["ratios"]:
            continue
        out.append({"sensor": sensor, "name": name, **read,
                    "figure": figure if (folder / "figures" / f"{figure}.png").is_file() else None})
    return out


SATELLITES_FILE = "satellites.json"


def satellite_view(root: Path, overview: dict) -> dict:
    """``<reports>/validation/satellites.json``, the Validation page's Satellites view: HYPSO against PACE OCI and
    Sentinel-3A/B OLCI at each satellite's own bands, from hypso-analysis' report tables under ``root`` (report/). Its
    pairs do not depend on the in-situ network (``hyperspectral.rrs_pairs`` takes none), so each satellite's come from the
    first network's report that has them. Per satellite: its bands; its matchups, [id, capture, site, HYPSO's time, the
    satellite's minutes from HYPSO]; the satellite's Rrs and each HYPSO method's at every band of each matchup (null: no
    pair; a method without the matchup: null for the whole row); the report's summary, ratio per band and figure
    (``satellites``). Never an in-situ value. In the report's pair tables ``sat`` is HYPSO (convolved to the satellite's
    band responses) and ``ref`` the satellite."""
    import pandas as pd
    times = {p[1]: p[3] for r in overview.get("references", {}).values() for p in r.get("pairs", [])}
    order = list(dict.fromkeys(m for r in overview.get("references", {}).values() for m in r.get("methods", [])))
    out = []
    for sensor, name, prefix, _ in SATELLITE_PARTS:
        for reference in REFERENCES:
            folder, csv = root / reference, root / reference / "tables" / f"{prefix}_pairs.csv"
            if not (csv.is_file() and csv.stat().st_size > 1):
                continue
            pairs = pd.read_csv(csv)
            if pairs.empty:
                continue
            bands = sorted(set(pairs["wavelength_nm"]))
            first = pairs.drop_duplicates("matchup_id")
            first = first.assign(time=first["capture"].map(times).fillna("")).sort_values(["time", "matchup_id"])
            row, col = {m: i for i, m in enumerate(first["matchup_id"])}, {w: j for j, w in enumerate(bands)}
            satellite, hypso = [[None] * len(bands) for _ in row], {}
            for r in pairs.itertuples():
                i, j = row[r.matchup_id], col[r.wavelength_nm]
                if satellite[i][j] is None:
                    satellite[i][j] = _number(r.ref, 5)
                values = hypso.setdefault(r.method, [None] * len(row))
                values[i] = values[i] or [None] * len(bands)
                values[i][j] = _number(r.sat, 5)
            methods = [m for m in order if m in hypso] + sorted(set(hypso) - set(order))
            stats = next((s for s in satellites(folder) if s["sensor"] == sensor), {})
            about = _read(folder / "index.json", {})
            out.append({"sensor": sensor, "name": name, "report": reference, "made": about.get("made"), "code": about.get("code"), "filters": about.get("filters"),
                        "bands": [_number(w) for w in bands], "methods": methods,
                        "matchups": [[r.matchup_id, r.capture, r.site, r.time, _number(r.dt_min, 4)] for r in first.itertuples()],
                        "satellite": satellite, "hypso": {m: hypso[m] for m in methods},
                        "summary": stats.get("summary", []), "ratios": stats.get("ratios", []),
                        "figures": [f for f in _figures(folder / "figures") if f["name"] == stats.get("figure")]})
            break
    return {"sensors": out}


def analysis(config, reports: Path, overview: dict, satellite: str = FIRST, tables_dir: Path | None = None) -> list[str]:
    """hypso-analysis' report against each network with pairs, of one HYPSO satellite (its rows of the table in
    ``tables_dir``, ``satellite_tables``), made into a new folder and then put in place of the old one (the website never
    sees half of one); index.json lists its figures (with their captions) and holds the main tables. Returns the networks
    done."""
    import shutil
    from hypso_calval_analysis.report import make_report
    tables_dir = tables_dir or config.tables_dir
    root = view_dir(reports, satellite) / "report"
    done = []
    for reference in REFERENCES:
        target = root / reference
        if reference not in overview.get("references", {}):
            shutil.rmtree(target, ignore_errors=True)
            continue
        part = root / f".{reference}.part"
        shutil.rmtree(part, ignore_errors=True)
        try:
            about = make_report(tables_dir, part, release=overview.get("releases") or None, n_boot=N_BOOT,
                                owt="auto" if reference == "aeronet_oc" else None, name="portal", reference=reference)
        except Exception:                                  # noqa: BLE001: the statistics are there without it
            logger.exception("analysis report against %s failed", reference)
            shutil.rmtree(part, ignore_errors=True)
            continue
        hyper = None
        if reference == "hypernets":
            try:
                hyper = hyperspectral(config, part, tables_dir)
            except Exception:                              # noqa: BLE001: the report is there without it
                logger.exception("hyperspectral figures failed")
        if reference in NO_FILES:                          # its values pair by pair: never a file to download
            for name in PAIR_TABLES:
                (part / name).unlink(missing_ok=True)
            if hyper:
                hyper["files"] = [f for f in hyper["files"] if (part / "hyperspectral" / "tables" / f).is_file()]
        tables = {}
        for key in ANALYSIS_TABLES:
            csv = part / "tables" / f"{key}.csv"
            if csv.is_file() and csv.stat().st_size > 1:
                import pandas as pd
                tables[key] = _records(pd.read_csv(csv), 4)
        index = {"reference": reference, "label": REFERENCES[reference], "hypso": satellite, "made": about.get("made"), "matchups": about.get("matchups"),
                 "sites": about.get("sites"), "methods": about.get("methods"), "release": about.get("release"), "code": about.get("code"),
                 "filters": about.get("filters"), "bootstrap": N_BOOT,
                 "figures": [f for f in _figures(part / "figures") if f["name"] not in SATELLITE_FIGURES], "hyperspectral": hyper,
                 "tables": tables, "files": sorted(p.name for p in (part / "tables").glob("*") if p.suffix in (".csv", ".tex"))}
        _write(part / "index.json", index)
        old = root / f".{reference}.old"
        shutil.rmtree(old, ignore_errors=True)
        if target.exists():
            os.replace(target, old)
        os.replace(part, target)
        shutil.rmtree(old, ignore_errors=True)
        done.append(reference)
    view = root.parent / SATELLITES_FILE                  # the Satellites view: once, not per network
    if any((root / r).is_dir() for r in REFERENCES):
        _write(view, satellite_view(root, overview))
    else:
        view.unlink(missing_ok=True)
    return done


REFERENCE_KEYS = ("time_utc", "time_diff_min", "center_latitude", "center_longitude", "mean_solar_zenith", "mean_sensor_zenith",
                  "mean_relative_azimuth", "foq_chl", "foq_wind", "satellite", "quantity", "clear_sky_ratio_750", "quality_flag",
                  "n_records", "n_passing", "file", "brdf", "foq_factor_443", "foq_factor_560", "foq_factor_667")


def water_types(reports: Path) -> dict:
    """{(matchup_id, source, ac_method): (optical water type, AVW nm)} from the AERONET-OC report's pyOWT table (every
    spectrum of the table, in-situ and HYPSO); {} without it."""
    import pandas as pd
    out = {}
    for satellite in HYPSO_SATELLITES:                    # each HYPSO satellite's report has its own captures' types
        path = view_dir(reports, satellite) / "report" / "aeronet_oc" / "tables" / "owt.csv"
        if not path.is_file():
            continue
        o = pd.read_csv(path, low_memory=False, usecols=lambda c: c in ("matchup_id", "source", "ac_method", "window", "owt", "AVW"))
        o = o[o["owt"].notna()]
        o = o[o["window"].fillna("").isin(["", "calval"])]
        out.update({(r.matchup_id, r.source, "" if r.ac_method != r.ac_method else r.ac_method): (str(r.owt), _number(r.AVW, 4)) for r in o.itertuples()})
    return out


def table_files(config, reports: Path) -> list[str]:
    """The whole matchup table to download: <reports>/validation/tables/ (CSV and Parquet), written to a part file then
    renamed; the spectra without the NO_FILES networks' own."""
    import shutil
    import pandas as pd
    folder = Path(reports) / FOLDER / "tables"
    folder.mkdir(parents=True, exist_ok=True)
    done = []
    for name in TABLE_FILES:
        src = config.tables_dir / name
        if src.is_file():
            tmp = folder / f".{name}.part"
            if name.startswith("spectra."):
                parquet = src.suffix == ".parquet"
                frame = pd.read_parquet(src) if parquet else pd.read_csv(src, low_memory=False)
                frame = frame[~frame["source"].isin(NO_FILES)]
                frame.to_parquet(tmp, index=False) if parquet else frame.to_csv(tmp, index=False)
            else:
                shutil.copyfile(src, tmp)
            os.replace(tmp, folder / name)
            done.append(name)
    return done


TABLE_FILES = ("matchups.csv", "spectra.csv", "matchups.parquet", "spectra.parquet")


def capture_files(config, reports: Path, names=None, sites=()) -> int:
    """<reports>/validation/<capture>.json: each matchup of the capture with the in-situ and the satellites' spectra, the
    in-situ record's details (time, geometry, chlorophyll, wind, AOD; for WATERHYPERNET its instrument and checks), the
    water types; and the capture's own rows of the table, <capture>.matchups.csv and <capture>.spectra.csv (without the NO_FILES
    networks' spectra, which only its JSON carries, for the charts)."""
    import pandas as pd
    folder = Path(reports) / FOLDER
    m_path, s_path = config.tables_dir / "matchups.csv", config.tables_dir / "spectra.csv"
    if not m_path.is_file() or m_path.stat().st_size <= 1:
        return 0
    matchups, spectra = pd.read_csv(m_path, low_memory=False), pd.read_csv(s_path, low_memory=False)
    for frame in (matchups, spectra):
        for column in ("window", "ac_method", "release", "grid", "product"):
            if column in frame:
                frame[column] = frame[column].astype(object).where(frame[column].notna(), "")
    keep = {"quality": ("percent_valid", "cv_median", "passes_quality", "time_diff_min", "center_distance_m", "pixel_valid",
                        "mean_solar_zenith", "mean_sensor_zenith", "aot_865", "time_utc", "satellite", "file")}   # file: the L2A, PACE OCI granule or OLCI product read
    written = 0
    present = set(matchups["capture"])
    types = water_types(reports)
    aoc_names = {s["name"]: s.get("aoc_name") or s["name"] for s in sites}
    folder.mkdir(parents=True, exist_ok=True)
    level = getattr(config.matchups, "aeronet_data_level", 15)
    for capture, rows in matchups.groupby("capture"):
        if names and capture not in names:
            continue
        sp = spectra[spectra["capture"] == capture]
        rows.to_csv(folder / f".{capture}.matchups.csv.part", index=False)
        os.replace(folder / f".{capture}.matchups.csv.part", folder / f"{capture}.matchups.csv")
        sp[~sp["source"].isin(NO_FILES)].to_csv(folder / f".{capture}.spectra.csv.part", index=False)
        os.replace(folder / f".{capture}.spectra.csv.part", folder / f"{capture}.spectra.csv")
        items = []
        for site, group in rows.groupby("site"):
            network = str(group["network"].iloc[0])
            entry = {"site": site, "network": network, "sources": []}
            ref = group[group["source"] == network]
            if len(ref):
                r = ref.iloc[0].to_dict()
                details = {k: (_number(r[k]) if isinstance(r[k], float) else (r[k].item() if hasattr(r[k], "item") else r[k]))
                           for k in REFERENCE_KEYS if k in r and r[k] == r[k] and r[k] != ""}
                aod = sp[(sp["site"] == site) & (sp["source"] == network) & (sp["product"] == "aod")].sort_values("wavelength_nm")
                if len(aod):
                    details["aod"] = [[_number(w, 5), _number(v, 4)] for w, v in zip(aod["wavelength_nm"], aod["mean"]) if v == v]
                if network == "aeronet_oc":
                    from hypso_calval import aeronet
                    day = pd.Timestamp(r["time_utc"]).date()
                    details["data_level"] = f"{level / 10:.1f}"
                    details["source_url"] = aeronet.query_url(aoc_names.get(site, site), day, level)
                entry["reference"] = details
            for r in group.to_dict("records"):
                if r["source"] not in REFERENCES and r.get("window") not in ("calval", ""):
                    continue
                key = (sp["site"] == site) & (sp["source"] == r["source"]) & (sp["ac_method"] == r["ac_method"]) \
                    & (sp["release"] == r["release"]) & (sp["window"] == r["window"]) & (sp["product"] == "rrs")
                source = {"source": r["source"], "method": r["ac_method"] or r["source"], "release": r["release"], "window": r["window"],
                          **{k: (_number(r[k]) if isinstance(r[k], float) else r[k]) for k in keep["quality"] if k in r and r[k] == r[k]}}
                for grid in ("aeronet", "native"):
                    g = sp[key & (sp["grid"] == grid)].sort_values("wavelength_nm")
                    if len(g):
                        source[grid] = [[_number(w, 5), _number(v)] for w, v in zip(g["wavelength_nm"], g["mean"])]
                kind = types.get((r["matchup_id"], r["source"], r["ac_method"] or ""))
                if kind:
                    source["owt"], source["avw"] = kind
                entry["sources"].append(source)
            items.append(entry)
        _write(folder / f"{capture}.json", {"capture": capture, "matchups": items})
        written += 1
    if not names and folder.is_dir():                     # captures no longer in the table (not the Satellites view's file)
        for path in [*folder.glob("*.json"), *folder.glob("*.csv")]:
            if path.name.split(".")[0] not in present and path.name != SATELLITES_FILE:
                path.unlink()
    return written


def update(reports: Path, names=None, most: int = 0, force: bool = False, path: Path | None = None, fresh: bool = False,
           report: bool = True, satellites: int = 0) -> dict:
    config, sites = load(path)
    config.data_dir.mkdir(parents=True, exist_ok=True)
    with open(config.data_dir / ".lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)                  # the worker's and refresh.sh's runs one after another
        made = match(config, sites, names, most, force, fresh)
        if satellites:                                     # the nightly job: the other satellites' files, then those captures again
            got = fetch(config, sites, satellites)
            made += match(config, sites, got, force=True) if got else []
        overview, done = Path(reports) / FILE, config.data_dir / "done.json"
        stale = not overview.is_file() or (done.is_file() and done.stat().st_mtime > overview.stat().st_mtime) \
            or (report and not (Path(reports) / FOLDER / "report").is_dir())       # no report made yet
        if made or stale or force or fresh:                         # also when an earlier run matched and then failed here
            tables = read_tables(config)
            overviews = {satellite: statistics(config, sites, satellite, tables) for satellite in HYPSO_SATELLITES}
            shown = [{"satellite": satellite, "folder": HYPSO_SATELLITES[satellite], "matchups": n} for satellite, o in overviews.items()
                     if (n := sum(r["matchups"] for r in o["references"].values())) or satellite == FIRST]
            for satellite, made_overview in overviews.items():
                made_overview["hypso_satellites"] = shown          # the page's choice of HYPSO satellite: those with matchups
                if satellite != FIRST and not made_overview["references"]:
                    shutil.rmtree(view_dir(reports, satellite), ignore_errors=True)
                    continue
                _write(overview_path(reports, satellite), made_overview)
                if report:
                    analysis(config, reports, made_overview, satellite, satellite_tables(config, tables, satellite))
            table_files(config, reports)
            capture_files(config, reports, names if names and not stale else None, sites)
            for name in names or []:                       # matched before, none now: its old file goes
                if name in made and (Path(reports) / FOLDER / f"{name}.json").is_file() and _read(config.data_dir / "done.json", {}).get(name, {}).get("status") != "done":
                    for suffix in (".json", ".matchups.csv", ".spectra.csv"):
                        (Path(reports) / FOLDER / f"{name}{suffix}").unlink(missing_ok=True)
    return {"matched": len(made)}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--reports", type=Path, default=portal_config.reports())
    parser.add_argument("--config", type=Path, default=None, help="the calval configuration (default: HYPSO_PORTAL_MATCHUPS, or hypso-prod's)")
    parser.add_argument("--capture", nargs="*", help="only these captures (when at a site)")
    parser.add_argument("--most", type=int, default=0, help="at most so many captures matched this time (0: all)")
    parser.add_argument("--force", action="store_true", help="match again even when their files did not change")
    parser.add_argument("--no-report", action="store_true", help="without hypso-analysis' report (figures and tables)")
    parser.add_argument("--fresh", action="store_true", help="match again and ask AERONET-OC again instead of its kept answers (with --capture)")
    parser.add_argument("--satellites", type=int, default=0, metavar="N",
                        help="also search and download PACE OCI and OLCI files (as the configuration enables them) "
                             "of at most N matched captures that lack them, then match those again (the worker's nightly job)")
    parser.add_argument("--wanting", action="store_true", help="only list the matched captures whose PACE OCI and OLCI files would be searched now")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s: %(message)s", datefmt="%H:%M:%S")
    if args.wanting:
        config, _ = load(args.config)
        names = wanting(config, _read(config.data_dir / "done.json", {}))
        print("\n".join(names) + f"\n{len(names)} matched captures lack PACE OCI or OLCI and are due a search")
        return 0
    out = update(args.reports, args.capture, args.most, args.force, args.config, args.fresh, not args.no_report, args.satellites)
    print(f"validation: {out['matched']} captures matched")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
