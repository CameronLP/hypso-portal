"""The latest orbit elements (TLE) of the HYPSO satellites, for where they are now on the map.

``python -m portal.build.tle`` asks CelesTrak (no account) for the elements of every object named HYPSO and writes
``<reports>/tle.json``: {"made": ..., "satellites": [{"name", "norad", "epoch", "line1", "line2"}], "status": [{"name", "norad", "launch", "decay"}]}
(the status from CelesTrak's satellite catalogue: also the ones no longer in orbit). The browser works out the
position from these. CelesTrak asks for the same data at most once every two hours, so a file younger than that is kept;
when CelesTrak cannot be reached the old file stays. A satellite that has re-entered (HYPSO-1, 2026-11-02) has no elements
and is left out.
"""
from __future__ import annotations

import argparse
import json
import os
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

from portal.common import config

FILE = "tle.json"
URL = "https://celestrak.org/NORAD/elements/gp.php?NAME=HYPSO&FORMAT=TLE"
SATCAT = "https://celestrak.org/satcat/records.php?NAME=HYPSO&FORMAT=JSON"
EVERY = 2 * 3600                       # seconds: CelesTrak's rule for asking again


def epoch(line1: str) -> str:
    """The time of the elements, from columns 19-32 of line 1 (YYDDD.DDDDDDDD)."""
    yy, day = int(line1[18:20]), float(line1[20:32])
    t = datetime(2000 + yy if yy < 57 else 1900 + yy, 1, 1, tzinfo=timezone.utc) + timedelta(days=day - 1)
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def checksum_ok(line: str) -> bool:
    s = sum(int(c) if c.isdigit() else c == "-" for c in line[:68])
    return len(line) >= 69 and line[68].isdigit() and s % 10 == int(line[68])


def parse(text: str) -> list[dict]:
    """Three-line sets (name, line 1, line 2) to records; broken sets are left out."""
    lines = [x.rstrip() for x in text.splitlines() if x.strip()]
    out = []
    for i in range(len(lines) - 2):
        name, l1, l2 = lines[i], lines[i + 1], lines[i + 2]
        if l1.startswith("1 ") and l2.startswith("2 ") and not name.startswith(("1 ", "2 ")) and checksum_ok(l1) and checksum_ok(l2) and l1[2:7] == l2[2:7]:
            out.append({"name": name.strip(), "norad": int(l1[2:7]), "epoch": epoch(l1), "line1": l1, "line2": l2})
    return sorted(out, key=lambda r: r["name"])


def _get(u: str) -> str:
    return urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "hypso-portal"}), timeout=30).read().decode()


def fetch(get=None) -> list[dict]:
    return parse((get or _get)(URL))


def status(get=None) -> list[dict]:
    """Launch and decay dates of every HYPSO in the catalogue; [] when it cannot be had."""
    try:
        rows = json.loads((get or _get)(SATCAT))
    except Exception:  # noqa: BLE001
        return []
    return sorted(({"name": r.get("OBJECT_NAME", ""), "norad": r.get("NORAD_CAT_ID"), "launch": r.get("LAUNCH_DATE") or "", "decay": r.get("DECAY_DATE") or ""}
                   for r in rows if isinstance(r, dict) and r.get("OBJECT_TYPE") == "PAY"), key=lambda r: r["name"])


def write(reports: Path, satellites: list[dict], cat: list[dict] | None = None) -> Path:
    path = Path(reports) / FILE
    new = path.with_name(f".{FILE}.{os.getpid()}")
    new.write_text(json.dumps({"made": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "source": "CelesTrak", "satellites": satellites, "status": cat or []}))
    new.replace(path)
    return path


def main(argv=None, get=None, now=time.time) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--force", action="store_true", help="ask even if the file is younger than two hours")
    args = parser.parse_args(argv)
    reports = args.reports.expanduser()
    path = reports / FILE
    if not args.force and path.is_file() and now() - path.stat().st_mtime < EVERY:
        return 0
    try:
        sats = fetch(get)
    except Exception as e:  # noqa: BLE001  (no network: keep the old file)
        print(f"tle: CelesTrak not reached ({e}); {path.name} kept")
        return 0
    if not sats:
        print("tle: no elements in CelesTrak's answer; kept")
        return 0
    reports.mkdir(parents=True, exist_ok=True)
    write(reports, sats, status(get))
    print(f"tle: {', '.join(s['name'] + ' (' + s['epoch'] + ')' for s in sats)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
