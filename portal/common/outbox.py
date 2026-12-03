"""How the web server hands work to the worker (``python -m portal.worker``), and how it knows the worker is there.

The server never starts a process. It writes a job, a small JSON file, to ``<root>/portal/outbox/`` (under a temporary name,
then renamed, so the worker never reads half a file); the worker takes the jobs in order, does them and deletes them. Kinds:
``rescan`` (``name``: one of the admins' rescans) and ``request`` (``id``, ``mode``: now or queue). Only checked values are
written, never text from a visitor. The worker writes ``<root>/portal/worker.json`` every few seconds (its heartbeat) and the
state of its rescans in ``<root>/portal/jobs.json``.
"""
from __future__ import annotations

import json
import os
import secrets
import socket
import time
from pathlib import Path

ALIVE_SECONDS = 90                     # a heartbeat older than this: the worker is not running


def folder(root: Path) -> Path:
    return Path(root) / "portal" / "outbox"


def write_json(path: Path, value) -> None:
    """Written whole or not at all."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(f".{path.name}.{os.getpid()}.part")
    part.write_text(json.dumps(value))
    os.replace(part, path)


def put(root: Path, kind: str, **fields) -> Path:
    # the name sorts as the jobs were asked for (nanoseconds first), so the worker takes them in that order
    path = folder(root) / f"{time.time_ns():020d}_{os.getpid()}_{secrets.token_hex(3)}_{kind}.json"
    write_json(path, {"kind": kind, **fields, "asked": time.time()})
    return path


def waiting(root: Path) -> list[tuple[Path, dict]]:
    """The jobs not done yet, oldest first."""
    out = []
    for path in sorted(folder(root).glob("*.json")):
        try:
            out.append((path, json.loads(path.read_text())))
        except (OSError, ValueError):
            continue
    return out


def beat(root: Path, **info) -> None:
    write_json(Path(root) / "portal" / "worker.json", {"pid": os.getpid(), "host": socket.gethostname(), "time": time.time(), **info})


def heartbeat(root: Path) -> dict | None:
    try:
        return json.loads((Path(root) / "portal" / "worker.json").read_text())
    except (OSError, ValueError):
        return None


def alive(root: Path, within: float = ALIVE_SECONDS) -> bool:
    last = heartbeat(root)
    return bool(last) and time.time() - float(last.get("time", 0)) < within
