"""Places and times of the captures on the HYPSO servers (from each capture's ``-meta.json``), for the map of what is not processed here.

``python -m portal.server_places --satellite HYPSO-2 --per-minute 30`` asks the server of one satellite for the captures it does not know yet,
at most that many a minute, and writes ``<reports>/server_places.json`` from all that is kept (``<reports>/server_previews``). A capture
whose meta file cannot be had is not asked again. Started from the management page, by hand or every so many hours.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import time
from pathlib import Path

from portal.common.previews import preview
from portal.common.servers import SERVERS
from portal.common import config

FILE = "server_places.json"


def known(reports: Path) -> dict[str, list[str]]:
    try:
        return json.loads((Path(reports) / "server_captures.json").read_text())["captures"]
    except (OSError, ValueError, KeyError):
        return {}


# more of a capture, for the columns of Capture processing: short key in server_places.json, key of the meta file, decimals
FACTS = (("sza", "solar_zenith_angle", 1), ("vza", "sat_zenith_angle", 1), ("off", "off_nadir", 1), ("exp", "exposure", 2), ("fps", "framerate", 2),
         ("lines", "lines", 0), ("samples", "samples", 0), ("bands", "bands", 0), ("bin", "binningfactor", 0), ("over", "overexposed_spectra_percentage", 1),
         ("gal", "gsd_along", 0), ("gac", "gsd_across", 0), ("area", "area", 0), ("down", "timestamp_downlinked", 0), ("mb", "byte_size_compressed_cube", 0))


def facts(m: dict) -> dict:
    """The numbers of FACTS that a meta file has (finite), and its georeferencing."""
    out = {}
    for short, key, nd in FACTS:
        try:
            v = float(m.get(key))
        except (TypeError, ValueError):
            continue
        if math.isfinite(v):
            v = v / 1e6 if short == "mb" else v
            out[short] = int(round(v)) if nd == 0 else round(v, nd)
    if isinstance(m.get("georeferencing"), str) and m["georeferencing"]:
        out["geo"] = m["georeferencing"][:20]
    return out


def write(reports: Path) -> int:
    """server_places.json from the kept meta files of every satellite: {satellite: {name: [lat, lon, "YYYY-MM-DDTHH:MM:SSZ", {facts}]}}."""
    out, n = {}, 0
    for satellite in SERVERS:
        for p in sorted((Path(reports) / "server_previews" / satellite).glob("*.json")):
            try:
                m = json.loads(p.read_text())
                lat, lon = float(m["target_latitude"]), float(m["target_longitude"])
            except (OSError, ValueError, KeyError, TypeError):
                continue
            if not (-90 <= lat <= 90 and -360 <= lon <= 360):
                continue
            when = str(m.get("timestamp_acquired_string") or "")[:19].replace(" ", "T")
            row = [round(lat, 4), round(((lon + 540) % 360) - 180, 4), when + "Z" if when else ""]
            more = facts(m)
            out.setdefault(satellite, {})[p.stem] = row + [more] if more else row
            n += 1
    path = Path(reports) / FILE
    new = path.with_name(f".{FILE}.{os.getpid()}")
    new.write_text(json.dumps({"made": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "captures": out}))
    new.replace(path)
    return n


def old(path: Path) -> bool:
    """A kept meta file from before more of its keys were kept."""
    try:
        return "solar_zenith_angle" not in json.loads(path.read_text())
    except (OSError, ValueError):
        return False


def fetch(reports: Path, satellite: str, per_minute: int, most: int | None = None, get=None, sleep=time.sleep) -> tuple[int, int]:
    """Ask for the meta files not kept yet; (asked, had)."""
    lists = known(reports)
    names = lists.get(satellite, [])
    folder = Path(reports) / "server_previews" / satellite
    todo = [n for n in names if not (folder / f"{n}.json.missing").is_file() and (not (folder / f"{n}.json").is_file() or old(folder / f"{n}.json"))][:most]
    pause, asked, had = 60.0 / max(1, per_minute), 0, 0
    allowed = lambda s, n: n in names  # noqa: E731
    for i, name in enumerate(todo):
        if i:
            sleep(pause)
        asked += 1
        had += preview(reports, satellite, name, "meta", allowed, again=(folder / f"{name}.json").is_file(), **({"get": get} if get else {})) is not None
        if asked % 100 == 0:
            print(f"{satellite}: {asked} of {len(todo)} asked, {had} places", flush=True)
            write(reports)
    return asked, had


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--satellite", choices=sorted(SERVERS), required=True)
    parser.add_argument("--per-minute", type=int, default=30, help="requests to the server a minute at most")
    parser.add_argument("--most", type=int, default=None, help="captures at most in this run")
    args = parser.parse_args(argv)
    reports = args.reports.expanduser()
    asked, had = fetch(reports, args.satellite, args.per_minute, args.most)
    print(f"{args.satellite}: {asked} asked, {had} places; {write(reports)} places known in all")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
