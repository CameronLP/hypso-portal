"""Every product of the library read again and its sha256 compared with the one its capture's ``capture.json`` recorded.

``python -m portal.build.library_checksums`` (the rescan job "Verify checksums", started by an admin; hours for the whole
library) writes ``<reports>/library_checksums.json``: when, how much was read, the files whose contents differ from their
record (silent corruption: same size and time, other bytes), the missing and unreadable ones, and per file when it was last
verified and whether it matched. ``--most-gb`` reads at most that much, the files verified longest ago (or never) first, so
that a later automatic run can go through the library a part at a time. The results are written as it goes.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import time
from pathlib import Path

from portal.common import config

FILE = "library_checksums.json"
CAPTURE = re.compile(r"^.+_\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ$")
CHUNK = 4 << 20
SAVE_EVERY = 60                                       # seconds between writes of the results while it reads


def recorded(library: Path) -> list[tuple[str, Path, str, int]]:
    """(key, path, sha256, size) of every product a capture's record has a sha256 for; key: <capture>/<file>."""
    out = []
    for top, dirs, _ in os.walk(library):
        here = Path(top)
        if not CAPTURE.match(here.name):
            continue
        dirs.clear()
        try:
            record = json.loads((here / "capture.json").read_text())
        except (OSError, ValueError):
            continue
        for href, asset in (record.get("assets") or {}).items():
            if asset.get("sha256"):
                rel = str(asset.get("href") or href)
                out.append((f"{here.name}/{rel}", here / rel, asset["sha256"], int(asset.get("size") or 0)))
    return out


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while block := f.read(CHUNK):
            h.update(block)
    return h.hexdigest()


def verify(root: Path, reports: Path, most_gb: float | None = None, now=time.time) -> dict:
    library, path = Path(root) / "library", Path(reports) / FILE
    try:
        old = json.loads(path.read_text())
    except (OSError, ValueError):
        old = {}
    verified: dict[str, list] = old.get("verified", {})               # key -> [time, "ok" | "differs" | "missing" | "unreadable"]
    files = recorded(library)
    live = {f[0] for f in files}                                     # products recorded now (others are forgotten)
    files.sort(key=lambda f: verified.get(f[0], [0])[0])              # longest ago (or never) first
    if most_gb is not None:
        budget, chosen = most_gb * 1e9, []
        for f in files:
            if budget <= 0:
                break
            chosen.append(f)
            budget -= f[3]
        files = chosen
    run = {"started": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now())), "planned": len(files), "planned_bytes": sum(f[3] for f in files),
           "checked": 0, "bytes": 0, "differs": [], "missing": [], "unreadable": [], "done": False}
    t0, saved = now(), now()

    def save() -> None:
        out = {"run": {**run, "seconds": round(now() - t0)}, "verified": {k: v for k, v in verified.items() if k in live},
               "made": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(now()))}
        new = path.with_name(f".{FILE}.{os.getpid()}")
        new.write_text(json.dumps(out))
        new.replace(path)
    for key, file, want, size in files:
        try:
            got = sha256(file)
            state = "ok" if got == want else "differs"
            run["bytes"] += size
        except FileNotFoundError:
            state = "missing"
        except OSError:
            state = "unreadable"
        run["checked"] += 1
        verified[key] = [round(now()), state]
        if state != "ok":
            run[state].append(key)
        if now() - saved > SAVE_EVERY:
            save()
            saved = now()
    run["done"] = True
    save()
    return {**run, "seconds": round(now() - t0)}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--root", type=Path, default=config.root())
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--most-gb", type=float, default=None, help="read at most this much, the files verified longest ago first")
    args = parser.parse_args(argv)
    r = verify(args.root.expanduser(), args.reports.expanduser(), args.most_gb)
    print(f"{r['checked']} products read ({r['bytes'] / 1e12:.2f} TB, {r['seconds']} s): {len(r['differs'])} differ from their record, "
          f"{len(r['missing'])} missing, {len(r['unreadable'])} unreadable")
    for k in ("differs", "missing", "unreadable"):
        for name in r[k]:
            print(f"{k}: {name}")
    return 1 if r["differs"] or r["missing"] or r["unreadable"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
