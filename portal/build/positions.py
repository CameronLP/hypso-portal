"""Captures away from their target (TODO 143), for admins: each capture's centre against where its target is.

A capture is named after its target (``bayofkotor_2026-...``), yet a buffer dump downlinked later can carry another place's
data under that name, and a direct georeferencing can be far off. Two references for where the target is: the target's
position in the capture's metadata (``target_latitude``/``target_longitude`` of ``input/<name>-meta.json``; empty for
some), and the middle (median) of the other captures of the same target. A capture farther than AWAY_KM from every
reference it has is listed; one with no reference at all is counted apart. Written to ``<reports>/positions.json``;
Administration, Status shows it. Only reading: nothing is moved or renamed.

    python -m portal.build.positions --catalog ~/HYPSO/catalog --reports ~/HYPSO/reports
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sqlite3
import statistics
import time
from collections import defaultdict
from pathlib import Path

from portal.common import config

FILE, AWAY_KM = "positions.json", 300


def km(a, b) -> float:
    """Great-circle distance of two (lat, lon) in km."""
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(min(1.0, h)))


def meta_target(folder: Path, name: str):
    """The target's (lat, lon) in the capture's metadata, None when it is empty or there is no metadata."""
    try:
        meta = json.loads((Path(folder) / "input" / f"{name}-meta.json").read_text())
        return float(meta["target_latitude"]), float(meta["target_longitude"])
    except (OSError, ValueError, KeyError, TypeError):
        return None


def middle(captures):
    """The median (lat, lon) of captures (dicts with lat, lon), longitudes taken around the first (a target at 180° too)."""
    ref = captures[0]["lon"]
    return statistics.median(c["lat"] for c in captures), statistics.median(((c["lon"] - ref + 180) % 360) - 180 + ref for c in captures)


def check(captures: list[dict], folders: dict[str, str], away_km: float = AWAY_KM) -> dict:
    """captures: the catalog's (name, target, lat, lon, ...); folders: name -> its library folder."""
    placed = [c for c in captures if c.get("lat") is not None and c.get("lon") is not None]
    by_target = defaultdict(list)
    for c in placed:
        by_target[c.get("target") or ""].append(c)
    away, unplaced = [], []
    for c in placed:
        own = meta_target(folders[c["name"]], c["name"]) if c["name"] in folders else None
        others = [x for x in by_target[c.get("target") or ""] if x is not c]
        peers = middle(others) if len(others) >= 2 else None
        meta_km = round(km((c["lat"], c["lon"]), own)) if own else None
        peers_km = round(km((c["lat"], c["lon"]), peers)) if peers else None
        refs = [d for d in (meta_km, peers_km) if d is not None]
        if not refs:
            unplaced.append(c["name"])
        elif min(refs) > away_km:
            away.append({"name": c["name"], "target": c.get("target", ""), "satellite": c.get("satellite", ""), "georeferencing": c.get("georeferencing", ""),
                         "lat": round(c["lat"], 4), "lon": round(c["lon"], 4), "meta_km": meta_km, "peers_km": peers_km, "peers": len(others)})
    away.sort(key=lambda a: -min(d for d in (a["meta_km"], a["peers_km"]) if d is not None))
    return {"made": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "away_km": away_km, "checked": len(placed), "away": away, "unplaced": sorted(unplaced)}


def update(catalog: Path, reports: Path) -> dict:
    catalog, reports = Path(catalog).expanduser(), Path(reports).expanduser()
    captures = json.loads((catalog / "captures.json").read_text())["captures"]
    db = sqlite3.connect(f"file:{catalog / 'catalog.sqlite'}?mode=ro", uri=True)
    try:
        folders = dict(db.execute("SELECT capture, folder FROM dataset_captures"))
    finally:
        db.close()
    out = check(captures, folders)
    path = reports / FILE
    new = path.with_name(f".{FILE}.{os.getpid()}")
    new.write_text(json.dumps(out, indent=1))
    new.replace(path)
    return out


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    args = parser.parse_args(argv)
    out = update(args.catalog, args.reports)
    print(f"{len(out['away'])} of {out['checked']} captures more than {out['away_km']} km from their target; {len(out['unplaced'])} without a reference")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
