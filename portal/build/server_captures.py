"""The captures on the HYPSO servers, for requests: ``python -m portal.server_captures`` writes ``<reports>/server_captures.json``.

Only folder listings are read (a few seconds); nothing is downloaded. A server that cannot be reached keeps its last list.
Needs hypso-workflow. ``--server HYPSO-2=http://...`` overrides where they are.
"""
from __future__ import annotations

import argparse
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from portal.common import config
from portal.common.servers import SERVERS

FILE = "server_captures.json"


def update(reports: Path, servers: dict, crawl) -> list[str]:
    """Write the list; the servers that failed."""
    path = Path(reports) / FILE
    try:
        captures = json.loads(path.read_text())["captures"]
    except (OSError, ValueError, KeyError):
        captures = {}
    try:
        dirs = json.loads(path.read_text()).get("dirs", {})
    except (OSError, ValueError, AttributeError):
        dirs = {}
    failed = []
    for satellite, url in servers.items():
        try:
            found = crawl(url, satellite)
            names = sorted({c.name for c in found})
            if not names:
                raise OSError("no captures listed")
            captures[satellite] = names
            # the target folder where it is not the name's target (airglow_minusZ_... in airglow/): links and previews need it
            folder = lambda c: (getattr(c, "url", "") or "").rstrip("/").split("/")[-2] if (getattr(c, "url", "") or "").count("/") >= 4 else ""  # noqa: E731
            dirs[satellite] = {c.name: folder(c) for c in found if folder(c) and folder(c) != c.name.rsplit("_", 1)[0]}
        except (OSError, ValueError) as error:
            failed.append(satellite)
            print(f"{satellite}: {error}", flush=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    new = path.with_name(f".{FILE}.{os.getpid()}")
    new.write_text(json.dumps({"made": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "captures": captures, "dirs": dirs}))
    new.replace(path)
    return failed


def main(argv=None) -> int:
    from hypso_workflow.captures import crawl
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--server", action="append", default=[], metavar="SATELLITE=URL")
    args = parser.parse_args(argv)
    servers = {**SERVERS, **dict(s.split("=", 1) for s in args.server)}
    failed = update(args.reports.expanduser(), servers, crawl)
    print(f"{len(servers) - len(failed)} servers listed, {len(failed)} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
