"""AC products made without the day's ancillary data, made again once the data is there (TODO 178).

Most gaps are temporary: a dropped connection, or the GMAO files not out yet (MERRA-2 comes some weeks after the date;
GEOS-IT near real time about a day after). From ``<reports>/provenance.json`` (field "ancillary", "<Method>: <source>"):

- ACOLITE on its defaults ("none, fixed values"): ACOLITE reads GMAO MERRA-2 (its ancillary_type), so only that.
- Toybox on fixed values or its MERRA-2 climatology (from 2026.12d): toybox reads MERRA-2, else GEOS-IT. Not a toybox
  product made in mode onboard on purpose (its ``ac_ancillary`` is exactly "none: fixed values (onboard)").
- Not POLYMER (it stops without ancillary data) nor OC-SMART (the same; it has no "none").

A product is due when the file it would read should exist (GEOS-IT after a day, MERRA-2 after 28 days) and a small
check shows it downloads (the first bytes of the GMAO file of the capture's hour from NASA's ocean data server, with the
Earthdata login of ~/.netrc, as the methods read it), so nothing reruns for nothing. Then a library reprocess of those
captures with that method only (portal.web.reprocess: through the queue, after every other job; at most ``--most``
captures, one method a night: the one with the most due). Nothing is started while another reprocess is not finished.
A capture is tried again at the earliest a week later, at most four times. What it found and did is in
``<reports>/ancillary_rerun.json``.

``python -m portal.ancillary_rerun --list`` shows what is due and starts nothing; the worker runs it each night when the
admins set a number of captures a night above 0 (Administration, Rescan: "Rerun AC without the day's ancillary data").
"""
from __future__ import annotations

import argparse
import calendar
import json
import os
import re
import time
from pathlib import Path

from portal.common import config
from portal.common.paths import capture_folder

FILE = "ancillary_rerun.json"
URL = "https://oceandata.sci.gsfc.nasa.gov/getfile/"
MERRA2 = ("GMAO_MERRA2.%Y%m%dT%H0000.MET.nc", 28)          # (file, days after the capture it should be there)
IT = ("GMAO_IT.%Y%m%dT%H0000.MET.NRT.nc", 1)
FILES = {"acolite": (MERRA2,), "toybox": (MERRA2, IT)}     # what each method reads, in its order
NAMES = {"ACOLITE": "acolite", "Toybox": "toybox"}         # provenance's names of the methods
ASKED_ONBOARD = "none: fixed values (onboard)"
RETRY_DAYS, MOST_TRIES = 7, 4
_TIME = re.compile(r"_(\d{4})-(\d\d)-(\d\d)T(\d\d)-(\d\d)-(\d\d)Z$")


def capture_time(name: str) -> float | None:
    m = _TIME.search(name)
    return calendar.timegm(tuple(int(x) for x in m.groups()) + (0, 0, 0)) if m else None


def without(value: str) -> bool:
    """A provenance ancillary value (after "<Method>: ") that means not the day's data."""
    return value.startswith("none") or value.startswith("climatology")


def asked_onboard(folder: Path, files: list[str]) -> bool:
    """Toybox files of a capture all made in mode onboard on purpose (no fallback named after it)."""
    import netCDF4
    seen = []
    for f in files:
        try:
            with netCDF4.Dataset(folder / f) as ds:
                seen.append(str(getattr(ds, "ac_ancillary", "")).strip())
        except OSError:
            continue
    return bool(seen) and all(s == ASKED_ONBOARD for s in seen)


def candidates(root: Path, reports: Path) -> list[dict]:
    """[{capture, method, had, time}] of the products made without the day's ancillary data, oldest capture first."""
    try:
        caps = json.loads((Path(reports) / "provenance.json").read_text())["captures"]
    except (OSError, ValueError, KeyError):
        return []
    out = []
    for name, entry in caps.items():
        t = capture_time(name)
        if t is None:
            continue
        for value in (entry.get("values") or {}).get("ancillary") or []:
            label, _, had = str(value).partition(": ")
            method = NAMES.get(label)
            if not method or not without(had):
                continue
            if method == "toybox" and had.startswith("none"):
                files = [f for f, (tool, _) in (entry.get("tools") or {}).items() if tool == "toybox"]
                if asked_onboard(capture_folder(Path(root) / "library" / "captures", name), files):
                    continue
            out.append({"capture": name, "method": method, "had": had, "time": t})
    unique = {(c["capture"], c["method"]): c for c in out}             # a capture's variants: once
    return sorted(unique.values(), key=lambda c: c["time"])


def files_for(c: dict, now: float) -> list[str]:
    """The GMAO files the method would read for the capture's hour and the next, those that should be out by now."""
    names = []
    for pattern, days in FILES[c["method"]]:
        if now - c["time"] < days * 86400:
            continue
        hour = int(c["time"] // 3600 * 3600)
        names.append([time.strftime(pattern, time.gmtime(h)) for h in (hour, hour + 3600)])
    return names


def downloads(name: str, session, timeout: float = 60) -> bool:
    """The file comes from the ocean data server (its first bytes are a netCDF-4 file), without reading the rest."""
    try:
        with session.get(URL + name, stream=True, timeout=timeout) as r:
            return r.status_code == 200 and next(r.iter_content(8), b"")[:4] == b"\x89HDF"
    except Exception:                                   # noqa: BLE001  (any network trouble: not there now)
        return False


def available(c: dict, now: float, session) -> str | None:
    """The source the method would find now (both files of the hour downloading), or None."""
    for pair in files_for(c, now):
        if all(downloads(n, session) for n in pair):
            return pair[0].split(".")[0]
    return None


def load(reports: Path) -> dict:
    try:
        return json.loads((Path(reports) / FILE).read_text())
    except (OSError, ValueError):
        return {}


def save(reports: Path, data: dict) -> None:
    path = Path(reports) / FILE
    new = path.with_name(f".{FILE}.{os.getpid()}")
    new.write_text(json.dumps(data, indent=1))
    new.replace(path)


def waiting(c: dict, tries: dict, now: float) -> bool:
    """Tried too lately or too often."""
    past = tries.get(f"{c['capture']} {c['method']}") or []
    return len(past) >= MOST_TRIES or bool(past and now - past[-1]["time"] < RETRY_DAYS * 86400)


def run(root: Path, reports: Path, tree: Path, most: int, now: float | None = None, session=None, start=None, listing=False) -> dict:
    """Find, check and (unless listing) start a reprocess of at most ``most`` captures of one method. start(method, names)
    starts it and returns its number (tests give their own); by default portal.web.reprocess."""
    now = time.time() if now is None else now
    data = load(reports)
    tries = data.get("tries") or {}
    found = candidates(root, reports)
    open_ = [c for c in found if files_for(c, now) and not waiting(c, tries, now)]
    result = {"time": now, "found": len(found), "by_method": {m: sum(c["method"] == m for c in found) for m in FILES},
              "too_early": sum(not files_for(c, now) for c in found), "checked": 0, "no_data": [], "started": None}
    if session is None:
        import requests
        session = requests.Session()
    ready: dict[str, list] = {}
    for c in open_:
        if result["checked"] >= max(3 * most, 3) or max((len(v) for v in ready.values()), default=0) >= most:
            break
        result["checked"] += 1
        source = available(c, now, session)
        if source:
            ready.setdefault(c["method"], []).append({**c, "source": source})
        else:
            result["no_data"].append(c["capture"] + " " + c["method"])
            if not listing:
                tries.setdefault(f"{c['capture']} {c['method']}", []).append({"time": now, "result": "no data yet"})
    result["ready"] = {m: [c["capture"] for c in cs] for m, cs in ready.items()}
    if ready and not listing and most > 0:
        method = max(ready, key=lambda m: len(ready[m]))
        names = [c["capture"] for c in ready[method][:most]]
        if start is None:
            from portal.web.reprocess import Reprocess
            rp = Reprocess(tree, root, queue_control=None)
            if rp.active() is not None:
                result["started"] = f"not now: reprocess {rp.active()} is not finished"
                names = []
            else:
                start = lambda m, ns: rp.start("ancillary rerun (nightly)", 1, "L2", [m], which={"names": ns, "scope": f"ancillary rerun: {m}, {len(ns)} captures"})  # noqa: E731
        if names:
            n = start(method, names)
            result["started"] = f"reprocess {n}: {method} for {len(names)} captures"
            for name in names:
                tries.setdefault(f"{name} {method}", []).append({"time": now, "result": f"reprocess {n}"})
    if not listing:
        save(reports, {"last": result, "tries": tries})
    return result


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--root", type=Path, default=config.root())
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--tree", type=Path, default=config.tree())
    parser.add_argument("--most", type=int, default=3, help="captures in tonight's reprocess (one method)")
    parser.add_argument("--list", action="store_true", help="show what is due and whether its data downloads; start nothing, write nothing")
    args = parser.parse_args(argv)
    r = run(args.root.expanduser(), args.reports.expanduser(), args.tree.expanduser(), args.most, listing=args.list)
    print(f"{r['found']} AC products without the day's ancillary data ({', '.join(f'{m} {n}' for m, n in r['by_method'].items())}); "
          f"{r['too_early']} too early for the data; {r['checked']} checked, {len(r['no_data'])} still without data")
    for m, names in r["ready"].items():
        print(f"data there for {m}: {', '.join(names)}")
    print(f"started: {r['started'] or 'nothing'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
