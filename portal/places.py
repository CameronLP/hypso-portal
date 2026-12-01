"""Names of the places of captures, from Nominatim (OpenStreetMap): ``python -m portal.places``.

Each place (the capture's target, else its centre, to 0.01 degrees) is asked once and kept in ``<reports>/places.json``;
at most one request per second, as Nominatim's usage policy asks. Only coordinates are sent. A place in open water has no
name; the nearest named point of a ring around it is used then, as "Near ...".
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sqlite3
import time
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

URL = "https://nominatim.openstreetmap.org/reverse"
FILE = "places.json"
RINGS = (10, 25, 60)                     # km
_last = [0.0]


def ask(lat: float, lon: float) -> dict | None:
    """Nominatim's answer; None where nothing is (open water). Raises OSError when it cannot be reached."""
    time.sleep(max(0.0, _last[0] + 1.1 - time.monotonic()))
    query = urlencode({"lat": f"{lat:.4f}", "lon": f"{lon:.4f}", "format": "jsonv2", "zoom": 10, "accept-language": "en"})
    try:
        with urlopen(Request(f"{URL}?{query}", headers={"User-Agent": "capture-portal/1.0"}), timeout=20) as r:
            answer = json.load(r)
    finally:
        _last[0] = time.monotonic()
    return None if "error" in answer else answer


def name_of(answer: dict) -> str | None:
    a = answer.get("address", {})
    local = next((a[k] for k in ("city", "town", "village", "municipality", "county", "state_district") if a.get(k)), None)
    parts = [local, a.get("state") if not local else None, a.get("country")]
    parts = list(dict.fromkeys(p for p in parts if p))
    return ", ".join(parts) or answer.get("name") or None


def find(lat: float, lon: float, ask=ask) -> str:
    """The place's name, "" when there is none nearby."""
    answer = ask(lat, lon)
    if answer and name_of(answer) and answer.get("address", {}).keys() - {"country", "country_code"}:
        return name_of(answer)
    for km in RINGS:
        for k in range(4):
            angle = math.pi / 2 * k
            near = ask(lat + km / 111.2 * math.cos(angle), lon + km / (111.2 * max(0.05, math.cos(math.radians(lat)))) * math.sin(angle))
            if near and name_of(near) and near.get("address", {}).keys() - {"country", "country_code"}:
                return "Near " + name_of(near)
    return name_of(answer) or "" if answer else ""


def target_of(folder: Path, lat, lon):
    """The aimed-at point in the capture's meta file, else the centre."""
    for path in sorted((Path(folder) / "input").glob("*-meta.json")):
        try:
            meta = json.loads(path.read_text())
            return float(meta["target_latitude"]), float(meta["target_longitude"])
        except (OSError, ValueError, KeyError, TypeError):
            continue
    return (lat, lon) if lat is not None and lon is not None else None


def update(catalog: Path, reports: Path, finder=find) -> tuple[int, int]:
    """Ask what is new; (asked, failed). The file holds {"places": {"lat,lon": name}, "captures": {capture: name}}."""
    path = Path(reports) / FILE
    try:
        places = json.loads(path.read_text())["places"]
    except (OSError, ValueError, KeyError):
        places = {}
    db = sqlite3.connect(f"file:{Path(catalog) / 'catalog.sqlite'}?mode=ro", uri=True)
    rows = db.execute("SELECT c.name, c.lat, c.lon, d.folder FROM captures c JOIN dataset_captures d ON d.capture = c.name").fetchall()
    db.close()
    captures, asked, failed = {}, 0, 0

    def save():
        path.parent.mkdir(parents=True, exist_ok=True)
        new = path.with_name(f".{path.name}.{os.getpid()}")
        new.write_text(json.dumps({"places": places, "captures": captures}, ensure_ascii=False))
        new.replace(path)

    for capture, lat, lon, folder in rows:
        at = target_of(folder, lat, lon)
        if at is None:
            continue
        key = f"{at[0]:.2f},{at[1]:.2f}"
        if key not in places and failed < 3:
            try:
                places[key] = finder(*at)
                asked += 1
            except (OSError, ValueError) as error:
                failed += 1
                print(f"{key}: {error}", flush=True)
        if places.get(key):
            captures[capture] = places[key]
    save()
    return asked, failed


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=Path("~/HYPSO/catalog"))
    parser.add_argument("--reports", type=Path, default=Path("~/HYPSO/reports"))
    args = parser.parse_args(argv)
    asked, failed = update(args.catalog.expanduser(), args.reports.expanduser())
    print(f"{asked} places asked, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
