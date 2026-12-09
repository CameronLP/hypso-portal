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

from portal.common.servers import SERVERS

NAME = re.compile(r"[A-Za-z0-9_.-]{3,120}")
MOST = 8_000_000                                              # bytes of one picture
META = ("target_latitude", "target_longitude", "timestamp_acquired_string", "lines", "samples", "location_description",
        # for the columns of Capture processing; a kept file without these is asked for again (portal.server_places)
        "bands", "binningfactor", "exposure", "framerate", "solar_zenith_angle", "sat_zenith_angle", "off_nadir", "gsd_along", "gsd_across",
        "area", "overexposed_spectra_percentage", "timestamp_downlinked", "byte_size_compressed_cube", "georeferencing",
        "cloud_pixels_percentage", "star_tracker_blinded_percentage", "pointing_off_earth", "flags", "latitude", "longitude",
        "solar_azimuth_angle", "sat_azimuth_angle", "timestamp_processed")


def _get(url: str, most: int) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "hypso-portal"}), timeout=15) as r:
        data = r.read(most + 1)
    if len(data) > most:
        raise OSError("too large")
    return data


_DIRS: dict = {}


def target_dir(reports: Path | None, satellite: str, name: str) -> str:
    """The capture's target folder on its server: its name's target, except where the server's listing says otherwise
    (``dirs`` of server_captures.json: airglow_minusZ_... in airglow/, bodyglow_... in bodyglow/)."""
    if reports is not None:
        path = Path(reports) / "server_captures.json"
        try:
            stamp = path.stat().st_mtime_ns
            if _DIRS.get("stamp") != (path, stamp):
                _DIRS.update(stamp=(path, stamp), dirs=json.loads(path.read_text()).get("dirs", {}))
            found = _DIRS["dirs"].get(satellite, {}).get(name)
            if found:
                return found
        except (OSError, ValueError, AttributeError):
            pass
    return name.rsplit("_", 1)[0]


def _folder(satellite: str, name: str, reports: Path | None = None) -> str:
    return f"{SERVERS[satellite]}/{target_dir(reports, satellite, name)}/{name}/"


def _keep(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    new = path.with_name(f".{path.name}.{os.getpid()}")
    new.write_bytes(data)
    new.replace(path)


def preview(reports: Path, satellite: str, name: str, what: str, known, get=_get, again: bool = False) -> Path | None:
    """The kept file of the picture ("picture") or the place and time ("meta"); None if it cannot be had.

    ``again``: ask even when kept (a meta file kept before more of its keys were); the kept one stays if the server fails."""
    if what not in ("picture", "meta") or satellite not in SERVERS or not NAME.fullmatch(name) or (known is not None and not known(satellite, name)):
        return None
    path = Path(reports) / "server_previews" / satellite / (f"{name}.png" if what == "picture" else f"{name}.json")
    if path.is_file() and not again:
        return path
    if path.with_suffix(path.suffix + ".missing").is_file():
        return None
    try:
        if what == "picture":
            data = get(_folder(satellite, name, reports) + f"{name}.png", MOST)
            if not data.startswith(b"\x89PNG"):
                raise OSError("not a PNG")
        else:
            meta = json.loads(get(_folder(satellite, name, reports) + f"{name}-meta.json", 200_000))
            data = json.dumps({k: meta.get(k) for k in META}).encode()
    except (OSError, ValueError):
        if again and path.is_file():
            return path
        _keep(path.with_suffix(path.suffix + ".missing"), b"")          # not asked again
        return None
    _keep(path, data)
    return path
