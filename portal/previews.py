"""Pictures and places of captures that are on the HYPSO servers but not processed here, for the request page.

Fetched once from the capture's folder on its server (``<name>.png`` and ``<name>-meta.json``) and kept in
``<reports>/server_previews``. Only captures in the servers' list (``portal.server_captures``) are asked for.
"""
from __future__ import annotations

import json
import os
import re
import urllib.request
from pathlib import Path

from portal.server_captures import SERVERS

NAME = re.compile(r"[A-Za-z0-9_.-]{3,120}")
MOST = 8_000_000                                              # bytes of one picture
META = ("target_latitude", "target_longitude", "timestamp_acquired_string", "lines", "samples", "location_description")


def _get(url: str, most: int) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "hypso-portal"}), timeout=15) as r:
        data = r.read(most + 1)
    if len(data) > most:
        raise OSError("too large")
    return data


def _folder(satellite: str, name: str) -> str:
    return f"{SERVERS[satellite]}/{name.rsplit('_', 1)[0]}/{name}/"


def _keep(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    new = path.with_name(f".{path.name}.{os.getpid()}")
    new.write_bytes(data)
    new.replace(path)


def preview(reports: Path, satellite: str, name: str, what: str, known, get=_get) -> Path | None:
    """The kept file of the picture ("picture") or the place and time ("meta"); None if it cannot be had."""
    if what not in ("picture", "meta") or satellite not in SERVERS or not NAME.fullmatch(name) or (known is not None and not known(satellite, name)):
        return None
    path = Path(reports) / "server_previews" / satellite / (f"{name}.png" if what == "picture" else f"{name}.json")
    if path.is_file():
        return path
    if path.with_suffix(path.suffix + ".missing").is_file():
        return None
    try:
        if what == "picture":
            data = get(_folder(satellite, name) + f"{name}.png", MOST)
            if not data.startswith(b"\x89PNG"):
                raise OSError("not a PNG")
        else:
            meta = json.loads(get(_folder(satellite, name) + f"{name}-meta.json", 200_000))
            data = json.dumps({k: meta.get(k) for k in META}).encode()
    except (OSError, ValueError):
        _keep(path.with_suffix(path.suffix + ".missing"), b"")          # not asked again
        return None
    _keep(path, data)
    return path
