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
import re
import sqlite3
import time
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from portal.common import config

URL = "https://nominatim.openstreetmap.org/reverse"
FILE = "places.json"
RINGS, NEAR = (10, 25, 60, 120, 200), 60     # km
VERSION = 2                              # raise it when the naming changes: places are then asked again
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


UNREADABLE = re.compile(r"\b(ward|cuartel|barrio|mandal|census|subdistrict|unorganized|partido|comuna|electoral)\b|\b[IVXL]{2,}$|\d|[^\u0000-ɏ'’. -]", re.I)
PREFIX = re.compile(r"^(Town|City|Township|Municipality|Village|Borough|Commune) of ", re.I)


def readable(name: str | None) -> str | None:
    """The name as an English reader expects it; None for administrative units and other scripts."""
    name = PREFIX.sub("", name or "").strip()
    return name if name and not UNREADABLE.search(name) else None


def name_of(answer: dict) -> str | None:
    """"Locality, Country" in English; None without both. A bare county also gets its state."""
    a = answer.get("address", {})
    country = readable(a.get("country"))
    if not country:
        return None
    local = next((n for k in ("city", "town", "village", "municipality") if (n := readable(a.get(k)))), None)
    state = readable(a.get("state") or a.get("province") or a.get("region"))
    if local is None:
        local = readable(a.get("county")) or readable(a.get("state_district"))
        local = ", ".join(dict.fromkeys(n for n in (local, state) if n)) or None
    return f"{local}, {country}" if local else None


def find(lat: float, lon: float, ask=ask) -> str:
    """The place's name; "Near ..." or, farther than NEAR, "Off ..." for open water; "" when nothing is found."""
    answer = ask(lat, lon)
    if answer and (name := name_of(answer)):
        return name
    for km in RINGS:
        for k in range(8 if km > NEAR else 4):
            angle = 2 * math.pi * k / (8 if km > NEAR else 4)
            at = ask(lat + km / 111.2 * math.cos(angle), lon + km / (111.2 * max(0.05, math.cos(math.radians(lat)))) * math.sin(angle))
            if at and (name := name_of(at)):
                return ("Near " if km <= NEAR else "Off ") + name
    return ""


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
        known = json.loads(path.read_text())
        places = known["places"] if known.get("version") == VERSION else {}
    except (OSError, ValueError, KeyError):
        places = {}
    db = sqlite3.connect(f"file:{Path(catalog) / 'catalog.sqlite'}?mode=ro", uri=True)
    rows = db.execute("SELECT c.name, c.lat, c.lon, d.folder FROM captures c JOIN dataset_captures d ON d.capture = c.name").fetchall()
    db.close()
    captures, asked, failed = {}, 0, 0

    def save():
        path.parent.mkdir(parents=True, exist_ok=True)
        new = path.with_name(f".{path.name}.{os.getpid()}")
        new.write_text(json.dumps({"version": VERSION, "places": places, "captures": captures}, ensure_ascii=False))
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
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    args = parser.parse_args(argv)
    asked, failed = update(args.catalog.expanduser(), args.reports.expanduser())
    print(f"{asked} places asked, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
