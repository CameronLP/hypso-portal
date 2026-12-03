"""Make the analysis that the website shows on each capture's page: ``python -m portal.reports [--dataset D] [--capture C ...] [--limit N]``.

One folder per capture, ``<reports>/<profile>/<capture>/``, made by ``src/hypso2_analyze.py --page``: ``page.json`` and
its figures, no copies of products. A report is made again only when the capture's products changed. Captures
that are being processed (``.lock``) are left for the next time. A failed report never replaces a good one.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from portal import config
from portal.webp import web_figures

ANALYZE = config.CODE / "src" / "hypso2_analyze.py"
MARKER, PAGE = "report.json", "page.json"
VERSION = 2                     # raise it when the analysis changes: all pages are then made again


def report_dir(reports: Path, folder: Path, capture: str) -> Path | None:
    """Where the report of a library capture is; None for a folder outside a library (no profile)."""
    folder = Path(folder)
    if folder.parent.name != "captures" or capture.startswith("."):
        return None
    return Path(reports) / folder.parent.parent.name / capture


def captures(catalog: Path, dataset: str | None = None, names=None):
    """(capture, folder, fingerprint of its products) of the captures that have an L1C, newest name last."""
    db = sqlite3.connect(f"file:{Path(catalog) / 'catalog.sqlite'}?mode=ro", uri=True)
    try:
        rows = db.execute("SELECT DISTINCT d.capture, d.folder FROM dataset_captures d JOIN products p "
                          "ON p.folder = d.folder AND p.level = 'L1C' WHERE ? IS NULL OR d.dataset = ? ORDER BY d.capture",
                          (dataset, dataset)).fetchall()
        for capture, folder in rows:
            if names and capture not in names:
                continue
            files = db.execute("SELECT file, size, sha256 FROM products WHERE folder = ? AND file LIKE '%.nc' ORDER BY file",
                               (folder,)).fetchall()
            yield capture, Path(folder), hashlib.sha256(json.dumps([VERSION, files]).encode()).hexdigest()
    finally:
        db.close()


def make_report(folder: Path, target: Path, fingerprint: str, command=None, timeout: int = 1800) -> bool:
    """Make one report beside its place, then move it there; True when it worked."""
    new = target.with_name(f".{target.name}.new")
    shutil.rmtree(new, ignore_errors=True)
    new.mkdir(parents=True)
    command = command or [sys.executable, str(ANALYZE), str(folder), "--page", "-o", str(new)]
    log = target.with_name(f"{target.name}.log")
    env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1", "MPLBACKEND": "Agg", "OMP_NUM_THREADS": os.environ.get("OMP_NUM_THREADS", "2")}
    try:
        with open(log, "w") as f:
            done = subprocess.run(command, stdout=f, stderr=subprocess.STDOUT, env=env, timeout=timeout).returncode == 0
    except subprocess.TimeoutExpired:
        done = False
    if not done or not (new / PAGE).is_file():
        shutil.rmtree(new, ignore_errors=True)
        return False
    web_figures(new)                                               # lossless WebP for the website; the PNGs stay
    (new / MARKER).write_text(json.dumps({"capture": target.name, "folder": str(folder), "products": fingerprint,
                                          "made": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}, indent=1))
    old = target.with_name(f".{target.name}.old")
    shutil.rmtree(old, ignore_errors=True)
    if target.exists():
        target.rename(old)
    new.rename(target)
    shutil.rmtree(old, ignore_errors=True)
    return True


def up_to_date(target: Path, fingerprint: str) -> bool:
    try:
        return json.loads((target / MARKER).read_text())["products"] == fingerprint
    except (OSError, ValueError, KeyError):
        return False


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--dataset")
    parser.add_argument("--capture", nargs="*")
    parser.add_argument("--limit", type=int, default=0, help="at most so many reports (default: no limit)")
    parser.add_argument("--force", action="store_true", help="also those that are up to date")
    args = parser.parse_args(argv)
    catalog, reports = args.catalog.expanduser(), args.reports.expanduser()
    made = failed = kept = 0
    for capture, folder, fingerprint in list(captures(catalog, args.dataset, args.capture)):
        target = report_dir(reports, folder, capture)
        if target is None:
            continue
        if not args.force and up_to_date(target, fingerprint):
            kept += 1
            continue
        if (folder / ".lock").exists():
            continue
        target.parent.mkdir(parents=True, exist_ok=True)
        if make_report(folder, target, fingerprint):
            made += 1
            print(f"{capture}: report made", flush=True)
        else:
            failed += 1
            print(f"{capture}: FAILED, see {target.with_name(target.name + '.log')}", flush=True)
        if args.limit and made + failed >= args.limit:
            break
    print(f"{made} made, {kept} up to date, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
