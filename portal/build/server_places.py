"""Places and times of the captures on the HYPSO servers (from each capture's ``-meta.json``), for the map of what is not processed here.

``python -m portal.server_places --satellite HYPSO-2 --per-minute 30`` asks the server of one satellite for the captures it does not know yet,
at most that many a minute, and writes ``<reports>/server_places.json`` from all that is kept (``<reports>/server_previews``). A capture
whose meta file cannot be had is not asked again. Started from the management page, by hand or every so many hours.

Each capture's folder and its ``processing-temp/`` are listed too (kept as ``<name>.files``): whether the ground processing made
the indirect georeferencing (``latitudes_indirectgeoref.dat``), the sea-land-cloud labels, ground control points, the RGB camera's
picture, the L1A and the raw cube. The indirect georeferencing can come days after the capture, so a capture without it is listed
again (at most once a day) until it is LIST_AGAIN_DAYS old. Every request to the server waits its turn (``--per-minute``).
"""
from __future__ import annotations

import argparse
import calendar
import json
import math
import os
import re
import time
from pathlib import Path

from portal.common.previews import _folder, _get, _keep, preview
from portal.common.servers import SERVERS
from portal.common import config

FILE = "server_places.json"
HREF = re.compile(r'href="([^"?/][^"]*)"')
LIST_AGAIN_DAYS = 30                                   # a capture without indirect georeferencing is listed again until this old
LISTING = 500_000                                      # bytes of one folder listing at most


def known(reports: Path) -> dict[str, list[str]]:
    try:
        return json.loads((Path(reports) / "server_captures.json").read_text())["captures"]
    except (OSError, ValueError, KeyError):
        return {}


# more of a capture, for the columns of Capture processing: short key in server_places.json, key of the meta file, decimals
FACTS = (("sza", "solar_zenith_angle", 1), ("vza", "sat_zenith_angle", 1), ("off", "off_nadir", 1), ("exp", "exposure", 2), ("fps", "framerate", 2),
         ("lines", "lines", 0), ("samples", "samples", 0), ("bands", "bands", 0), ("bin", "binningfactor", 0), ("over", "overexposed_spectra_percentage", 1),
         ("gal", "gsd_along", 0), ("gac", "gsd_across", 0), ("area", "area", 0), ("down", "timestamp_downlinked", 0), ("mb", "byte_size_compressed_cube", 0))


# what the listings of a capture's folder (c: the file name after the capture's name) and processing-temp/ (t) show:
# short key in server_places.json (1 when there), where, file
FILES = (("ig", "t", "latitudes_indirectgeoref.dat"), ("slc", "t", "sea-land-cloud.labels"), ("gcp", "t", "gcp.points"),
         ("rgbc", "t", "rgb-camera-image-debayered.png"), ("l1a", "c", "-l1a.nc"), ("bip", "c", ".bip"))


def km_between(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = math.pi / 180
    h = math.sin((lat2 - lat1) * r / 2) ** 2 + math.cos(lat1 * r) * math.cos(lat2 * r) * math.sin((lon2 - lon1) * r / 2) ** 2
    return 12742 * math.asin(min(1.0, math.sqrt(h)))


def facts(m: dict, files: dict | None = None, name: str = "") -> dict:
    """The numbers of FACTS that a meta file has (finite), its georeferencing, cloud, star tracker and pointing, how far the
    capture's centre is from its target, and (from the listings, when there are) which files the server has."""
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
    for short, key in (("cl", "cloud_pixels_percentage"), ("stb", "star_tracker_blinded_percentage")):
        try:
            v = float(m.get(key))
            if math.isfinite(v):
                out[short] = round(v, 1)
        except (TypeError, ValueError):
            pass
    if isinstance(m.get("pointing_off_earth"), bool):
        out["poe"] = int(m["pointing_off_earth"])
    if isinstance(m.get("flags"), list) and m["flags"]:
        out["flags"] = ", ".join(str(f) for f in m["flags"])[:120]
    try:
        q = [float(m[k]) for k in ("latitude", "longitude", "target_latitude", "target_longitude")]
        if all(math.isfinite(v) for v in q) and abs(q[0]) <= 90 and abs(q[2]) <= 90 and (q[0], q[1]) != (0.0, 0.0):
            out["dc"] = int(round(km_between(*q)))
    except (KeyError, TypeError, ValueError):
        pass
    if files and files.get("capture") is not None:
        temp = set(files.get("temp") or [])
        cap = set(files["capture"])
        for short, where, f in FILES:
            out[short] = int(f in temp if where == "t" else name + f in cap)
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
            more = facts(m, listed(p.with_suffix(".files")), p.stem)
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
        return "cloud_pixels_percentage" not in json.loads(path.read_text())
    except (OSError, ValueError):
        return False


def listed(path: Path) -> dict | None:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return None


def acquired(name: str) -> float | None:
    try:
        return calendar.timegm(time.strptime(name.rsplit("_", 1)[1], "%Y-%m-%dT%H-%M-%SZ"))
    except (IndexError, ValueError):
        return None


def list_again(path: Path, name: str, now: float) -> bool:
    """The capture's folder is to be listed (again): never listed, or still without indirect georeferencing while young."""
    files = listed(path)
    if files is None:
        return True
    t, when = files.get("listed", 0), acquired(name)
    if files.get("capture") is None:                          # the folder could not be listed: again a week later
        return now - t > 7 * 86400
    if "latitudes_indirectgeoref.dat" in (files.get("temp") or []):
        return False
    return when is not None and t - when < LIST_AGAIN_DAYS * 86400 and now - t > 86400


def fetch(reports: Path, satellite: str, per_minute: int, most: int | None = None, get=None, sleep=time.sleep, now=time.time) -> tuple[int, int]:
    """Ask for the meta files not kept yet, and list the folders not listed yet (or to list again); (captures asked, metas had)."""
    lists = known(reports)
    names = lists.get(satellite, [])
    folder = Path(reports) / "server_previews" / satellite
    get = get or _get
    t = now()
    needs_meta = lambda n: not (folder / f"{n}.json").is_file() or old(folder / f"{n}.json")  # noqa: E731
    todo = [n for n in names if not (folder / f"{n}.json.missing").is_file() and (needs_meta(n) or list_again(folder / f"{n}.files", n, t))][:most]
    pause, asked, had, requests = 60.0 / max(1, per_minute), 0, 0, 0
    allowed = lambda s, n: n in names  # noqa: E731

    def wait() -> None:                                       # each request to the server in its turn
        nonlocal requests
        if requests:
            sleep(pause)
        requests += 1

    def listing(url: str) -> list[str] | None:
        wait()
        try:
            return HREF.findall(get(url, LISTING).decode("utf-8", "replace"))
        except (OSError, ValueError):
            return None
    for name in todo:
        asked += 1
        if needs_meta(name):
            wait()
            got = preview(reports, satellite, name, "meta", allowed, again=(folder / f"{name}.json").is_file(), get=get) is not None
            had += got
            if not got:
                continue
        if list_again(folder / f"{name}.files", name, t):
            url = _folder(satellite, name, reports)
            cap = listing(url)
            temp = listing(url + "processing-temp/") if cap and "processing-temp/" in cap else None
            _keep(folder / f"{name}.files", json.dumps({"listed": round(now()), "capture": cap, "temp": temp}).encode())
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
