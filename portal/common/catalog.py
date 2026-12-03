"""Reading the catalog (``catalog/*.json``), shared by the server and the worker: cached until a file changes."""
from __future__ import annotations

import json
from pathlib import Path

_LOADED: dict = {}


def load_json(path: Path):
    """A JSON file, read again only when it changed."""
    stamp = path.stat().st_mtime_ns
    kept = _LOADED.get(path)
    if not kept or kept[0] != stamp:
        kept = _LOADED[path] = (stamp, json.loads(path.read_text()))
    return kept[1]


def catalog_datasets(catalog: Path) -> dict:
    """{name: the visibility the catalog gives it} for the catalog's datasets."""
    try:
        return {d["name"]: d.get("visibility") or "" for d in load_json(Path(catalog) / "datasets.json")["datasets"]}
    except (OSError, ValueError, KeyError):
        return {}


def footprints(catalog: Path) -> dict:
    """{capture: footprint geometry} of the catalog."""
    try:
        return {(f.get("properties") or {}).get("name") or f.get("id"): f.get("geometry") for f in load_json(Path(catalog) / "footprints.json")["features"]}
    except (OSError, ValueError, KeyError):
        return {}


def hidden_captures(catalog: Path, hidden: set) -> set:
    """Captures that are only in hidden datasets."""
    try:
        captures = load_json(Path(catalog) / "captures.json")["captures"]
    except (OSError, ValueError, KeyError):
        return set()
    return {c["name"] for c in captures if c.get("datasets") and all(d["dataset"] in hidden for d in c["datasets"])}
