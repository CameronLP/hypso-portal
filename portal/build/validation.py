"""Validation against in-situ measurements (TODO 174): ``python -m portal.build.validation`` keeps the portal's own matchup
table and its statistics up to date.

The matchups are hypso-calval's (``match_capture``: the same windows, sites, time limits and HYPERNETS handling as the
cal/val datasets), made with the portal's own calval configuration (``<hypso-prod>/datasets/portal_matchups/calval.yaml``,
or ``HYPSO_PORTAL_MATCHUPS``) into its own folder: a table of its own, apart from the analysis datasets'. Which methods
are compared is that configuration's profile (OC-SMART and toybox; others when added there); PACE OCI and OLCI only when
it enables them. The pairing, filters and statistics are hypso-analysis's (``data.pairs`` with its default filters,
``statistics.metrics_by_band`` and ``by_site``), against AERONET-OC and against WATERHYPERNET.

Every library capture whose target has a site is matched once, and again when its L2A files change (``done.json`` in the
table's folder keeps each capture's files). Then the tables (``tables/``: CSV, Parquet, SQLite) and the website's files:
``<reports>/validation.json`` (statistics and every pair) and ``<reports>/validation/<capture>.json`` (its spectra).
"""
from __future__ import annotations

import argparse
import fcntl
import json
import logging
import math
import os
import time
from dataclasses import asdict
from pathlib import Path

from portal.common import config as portal_config

logger = logging.getLogger("portal.validation")

FILE, FOLDER = "validation.json", "validation"
REFERENCES = {"aeronet_oc": "AERONET-OC", "hypernets": "WATERHYPERNET"}
N_BOOT = 1000                                    # bootstrap draws of the 95 % intervals (hypso-analysis' default is 10000)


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


def match(config, sites, names=None, most: int = 0, force: bool = False) -> list[str]:
    """Matchups of the captures not matched yet or whose L2A files changed; returns the ones done."""
    from hypso_calval.matchups import match_capture
    done_file = config.data_dir / "done.json"
    done = _read(done_file, {})
    found = candidates(config, sites, names)
    todo = sorted(n for n, (_, sig) in found.items() if force or done.get(n, {}).get("files") != sig)
    if most:
        todo = todo[:most]
    made = []
    for i, name in enumerate(todo, 1):
        folder, sig = found[name]
        start = time.time()
        try:
            out = match_capture(folder, config, sites)
            status, note = out.get("status", "?"), out.get("reason", "")
        except Exception as error:                         # noqa: BLE001: one capture's failure must not stop the others
            logger.exception("%s: matchups failed", name)
            status, note = "failed", str(error)[:300]
        done[name] = {"files": sig, "status": status, "note": note, "time_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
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


def statistics(config, sites) -> dict:
    """The tables from every capture's matchups, and the website's overview (statistics and pairs)."""
    import pandas as pd
    from hypso_calval.tables import combine, write_index, write_parquet
    from hypso_calval_analysis import data, statistics as stats
    matchups_csv, spectra_csv = combine(config.outputs_root, config.tables_dir)
    out = {"built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "references": {}, "sites": {}, "captures": [],
           "settings": {"box_size": config.matchups.box_size, "max_time_diff_min": config.matchups.max_time_diff_min,
                        "hypernets_max_time_diff_min": config.hypernets.max_time_diff_min, "min_percent_valid": config.matchups.min_percent_valid,
                        "aeronet_sza_max": config.matchups.aeronet_sza_max, "window": "calval", "filters": asdict(data.Filters()),
                        "methods": [m.method for m in config.processing.methods], "pace": config.pace.enabled, "olci": config.olci.enabled}}
    for site in sites:
        out["sites"][site["name"]] = {"network": site["network"], "latitude": _number(site["latitude"]), "longitude": _number(site["longitude"]),
                                      "aoc_name": site.get("aoc_name") or site["name"], "matchups": 0}
    if matchups_csv.stat().st_size <= 1:
        return out
    spectra = pd.read_csv(spectra_csv, low_memory=False)
    matchups = pd.read_csv(matchups_csv, low_memory=False)
    write_parquet(matchups, spectra, config.tables_dir)
    write_index(matchups, spectra, config.tables_dir / "matchups.sqlite")
    tables = data.Tables.read(config.tables_dir)
    releases = _releases(tables)
    out["releases"] = releases
    out["captures"] = sorted(set(tables.matchups.loc[tables.matchups["source"].isin(list(REFERENCES)), "capture"]))
    for reference, label in REFERENCES.items():
        refs = tables.matchups[tables.matchups["source"] == reference]
        if refs.empty:
            continue
        for site, n in refs.groupby("site")["matchup_id"].nunique().items():
            if site in out["sites"]:
                out["sites"][site]["matchups"] += int(n)
        pairs = data.pairs(tables, release=releases, reference=reference)
        if pairs.empty:
            continue
        kept = pairs[pairs["filtered"] == ""].dropna(subset=["ref", "sat"])
        metrics = stats.metrics_by_band(kept, n_boot=N_BOOT) if len(kept) else pd.DataFrame()
        by_site = stats.by_site(kept) if len(kept) else pd.DataFrame()
        per_site = {site: _records(stats.metrics_by_band(g, n_boot=N_BOOT)) for site, g in kept.groupby("site")} if len(kept) else {}
        listed = pairs[pairs["ref"].notna()]
        out["references"][reference] = {
            "label": label, "methods": sorted(set(pairs["method"])), "bands": sorted(int(b) for b in set(pairs["band"])),
            "matchups": int(refs["matchup_id"].nunique()),
            "metrics": _records(metrics), "by_site": _records(by_site), "site_metrics": per_site,
            # one row per matchup, method and band: [matchup, capture, site, time, method, band, ref, sat, filtered]
            "pairs": [[r.matchup_id, r.capture, r.site, str(r.hypso_time_utc)[:19], r.method, int(r.band), _number(r.ref), _number(r.sat), r.filtered or ""]
                      for r in listed.itertuples()]}
    return out


def capture_files(config, reports: Path, names=None) -> int:
    """<reports>/validation/<capture>.json: each matchup of the capture with the in-situ and the satellites' spectra."""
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
                        "mean_solar_zenith", "mean_sensor_zenith", "aot_865", "time_utc", "satellite")}
    written = 0
    present = set(matchups["capture"])
    for capture, rows in matchups.groupby("capture"):
        if names and capture not in names:
            continue
        sp = spectra[spectra["capture"] == capture]
        items = []
        for site, group in rows.groupby("site"):
            entry = {"site": site, "network": str(group["network"].iloc[0]), "sources": []}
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
                entry["sources"].append(source)
            items.append(entry)
        _write(folder / f"{capture}.json", {"capture": capture, "matchups": items})
        written += 1
    if not names and folder.is_dir():                     # captures no longer in the table
        for path in folder.glob("*.json"):
            if path.stem not in present:
                path.unlink()
    return written


def update(reports: Path, names=None, most: int = 0, force: bool = False, path: Path | None = None) -> dict:
    config, sites = load(path)
    config.data_dir.mkdir(parents=True, exist_ok=True)
    with open(config.data_dir / ".lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)                  # the worker's and refresh.sh's runs one after another
        made = match(config, sites, names, most, force)
        overview, done = Path(reports) / FILE, config.data_dir / "done.json"
        stale = not overview.is_file() or (done.is_file() and done.stat().st_mtime > overview.stat().st_mtime)
        if made or stale or force:                         # also when an earlier run matched and then failed here
            _write(overview, statistics(config, sites))
            capture_files(config, reports, names if names and not stale else None)
    return {"matched": len(made)}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--reports", type=Path, default=portal_config.reports())
    parser.add_argument("--config", type=Path, default=None, help="the calval configuration (default: HYPSO_PORTAL_MATCHUPS, or hypso-prod's)")
    parser.add_argument("--capture", nargs="*", help="only these captures (when at a site)")
    parser.add_argument("--most", type=int, default=0, help="at most so many captures matched this time (0: all)")
    parser.add_argument("--force", action="store_true", help="match again even when their files did not change")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s: %(message)s", datefmt="%H:%M:%S")
    out = update(args.reports, args.capture, args.most, args.force, args.config)
    print(f"validation: {out['matched']} captures matched")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
