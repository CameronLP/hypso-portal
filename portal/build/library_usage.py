"""How much room the library takes, and whether its products are still as recorded: ``<reports>/library_usage.json``.

``python -m portal.build.library_usage`` walks ``<root>/library`` once (names and sizes only, no file is read) and writes:
the bytes and files per kind (the product levels, pictures, inputs, intermediate work, records), per year of capture and per
satellite, the largest captures, the disk the library is on, and a short history of the totals (one a day). Each product that
a capture's ``capture.json`` records (size, mtime, sha256) is checked against the file: missing, another size, or changed
since it was recorded (another mtime). That costs nothing more than the walk; reading the files to check their sha256 is a
separate, slower scan. The worker runs this once a day, at the lowest priority; an admin can start it from Administration.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import time
from collections import defaultdict
from pathlib import Path

from portal.common import config

FILE = "library_usage.json"
CAPTURE = re.compile(r"^(?P<target>.+)_(?P<year>\d{4})-\d\d-\d\dT\d\d-\d\d-\d\dZ$")   # a capture's folder, in any layout (flat or YYYY/YYYY_MM)
LEVEL = re.compile(r"\.(L1A|L1B|L1C|L1D|L2A|L2B)\.")
KINDS = ("L1A", "L1B", "L1C", "L1D", "L2A", "L2B", "pictures", "inputs", "work", "records", "other")
HISTORY_DAYS = 120
EXAMPLES = 40                                        # of each kind of mismatch, by name; the counts are complete


def kind_of(rel: str) -> str:
    """The kind of a file by its place in its capture's folder."""
    top = rel.split("/", 1)[0]
    if "/" in rel:
        return {"images": "pictures", "input": "inputs", "work": "work"}.get(top, "other")
    if m := LEVEL.search(rel):
        return m[1]
    if rel.endswith((".json", ".log")):
        return "records"
    return "other"


def satellite_of(record: dict) -> str:
    props = record.get("properties") or {}
    return str(props.get("platform") or props.get("hypso:satellite") or props.get("satellite") or "unknown")


def check(folder: Path, record: dict, seen: dict[str, tuple[int, float]], out: dict) -> None:
    """The recorded products of one capture against what is on disk (seen: its files, path in the folder -> size, mtime)."""
    name = folder.name
    recorded = set()
    for href, asset in (record.get("assets") or {}).items():
        if not asset.get("sha256"):
            continue
        rel = str(asset.get("href") or href)
        recorded.add(rel)
        out["checked"] += 1
        got = seen.get(rel)
        if got is None:
            bad = "missing"
        elif asset.get("size") is not None and got[0] != asset["size"]:
            bad = "size"
        elif asset.get("mtime") is not None and abs(got[1] - float(asset["mtime"])) > 2:
            bad = "changed"
        else:
            continue
        out[bad] += 1
        if len(out["examples"][bad]) < EXAMPLES:
            out["examples"][bad].append(f"{name}/{rel}")
    for rel in seen:
        if "/" not in rel and LEVEL.search(rel) and rel.endswith(".nc") and rel not in recorded:
            out["unrecorded"] += 1
            if len(out["examples"]["unrecorded"]) < EXAMPLES:
                out["examples"]["unrecorded"].append(f"{name}/{rel}")


def measure(library: Path) -> dict:
    """One walk of the library: sizes by kind, year and satellite, the largest captures, the products against their records."""
    library = Path(library)
    kinds = {k: {"bytes": 0, "files": 0} for k in KINDS}
    years: dict[str, dict] = defaultdict(lambda: {"bytes": 0, "captures": 0})
    sats: dict[str, dict] = defaultdict(lambda: {"bytes": 0, "captures": 0})
    caps, outside = [], {"bytes": 0, "files": 0}
    records = {"captures": 0, "without_record": 0, "checked": 0, "missing": 0, "size": 0, "changed": 0, "unrecorded": 0,
               "examples": {"missing": [], "size": [], "changed": [], "unrecorded": []}}
    for top, dirs, files in os.walk(library):
        here = Path(top)
        if CAPTURE.match(here.name):
            dirs.clear()                                              # the whole capture at once, below
            seen: dict[str, tuple[int, float]] = {}
            total = 0
            for sub, _, names in os.walk(here):
                for n in names:
                    p = Path(sub) / n
                    try:
                        st = p.lstat()
                    except OSError:
                        continue
                    rel = p.relative_to(here).as_posix()
                    seen[rel] = (st.st_size, st.st_mtime)
                    k = kind_of(rel)
                    kinds[k]["bytes"] += st.st_size
                    kinds[k]["files"] += 1
                    total += st.st_size
            year = CAPTURE.match(here.name)["year"]
            record = None
            try:
                record = json.loads((here / "capture.json").read_text())
            except (OSError, ValueError):
                pass
            sat = satellite_of(record) if record else "unknown"
            years[year]["bytes"] += total
            years[year]["captures"] += 1
            sats[sat]["bytes"] += total
            sats[sat]["captures"] += 1
            caps.append((total, here.name))
            records["captures"] += 1
            if record is None:
                records["without_record"] += 1
            else:
                check(here, record, seen, records)
            continue
        for n in files:                                               # not in a capture's folder (indexes, lists, leftovers)
            try:
                outside["bytes"] += (here / n).lstat().st_size
                outside["files"] += 1
            except OSError:
                pass
    caps.sort(reverse=True)
    total = sum(k["bytes"] for k in kinds.values()) + outside["bytes"]
    kinds = {k: v for k, v in kinds.items() if v["files"]}           # only the kinds there are
    return {"kinds": kinds, "years": dict(sorted(years.items())), "satellites": dict(sorted(sats.items())), "outside": outside,
            "captures": len(caps), "bytes": total, "files": sum(k["files"] for k in kinds.values()) + outside["files"],
            "largest": [{"capture": n, "bytes": b} for b, n in caps[:10]], "records": records}


def write(root: Path, reports: Path) -> dict:
    library = Path(root) / "library"
    started = time.time()
    out = measure(library)
    try:
        du = shutil.disk_usage(library)
        out["disk"] = {"total": du.total, "used": du.used, "free": du.free}
    except OSError:
        out["disk"] = None
    path = Path(reports) / FILE
    try:
        history = json.loads(path.read_text()).get("history", [])
    except (OSError, ValueError):
        history = []
    day = time.strftime("%Y-%m-%d", time.gmtime())
    history = [h for h in history if h.get("day") != day] + [{"day": day, "bytes": out["bytes"], "captures": out["captures"]}]
    out.update(history=history[-HISTORY_DAYS:], made=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), seconds=round(time.time() - started, 1))
    new = path.with_name(f".{FILE}.{os.getpid()}")
    new.write_text(json.dumps(out))
    new.replace(path)
    return out


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--root", type=Path, default=config.root())
    parser.add_argument("--reports", type=Path, default=config.reports())
    args = parser.parse_args(argv)
    out = write(args.root.expanduser(), args.reports.expanduser())
    r = out["records"]
    print(f"{out['captures']} captures, {out['bytes'] / 1e12:.2f} TB in {out['files']} files ({out['seconds']} s); products checked {r['checked']}: "
          f"{r['missing']} missing, {r['size']} another size, {r['changed']} changed, {r['unrecorded']} not recorded")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
