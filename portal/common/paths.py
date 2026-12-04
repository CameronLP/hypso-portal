"""Names and places that the web server and the makers share: where a capture's analysis is, and what marks it finished.

Captures and their reports are split by the year and month of the capture: ``<root>/YYYY/YYYY_MM/<capture>`` (as
hypso_workflow.layout, which the portal does not import; tests/test_paths.py keeps the two the same). While the move from
the old flat layout is under way, a flat folder that is still there is used.
"""
from __future__ import annotations

import re
from pathlib import Path

MARKER, PAGE = "report.json", "page.json"         # MARKER: the analysis is finished (it names its sources); PAGE: what the site shows
_TIME = re.compile(r"_(\d{4})-(\d{2})-\d{2}T\d{2}-\d{2}-\d{2}Z$")


def shard(capture: str) -> tuple[str, ...]:
    """The folders between a root and a capture: ("2025", "2025_03"), or ("undated",)."""
    m = _TIME.search(capture)
    return (m[1], f"{m[1]}_{m[2]}") if m else ("undated",)


def capture_folder(root: Path, capture: str) -> Path:
    """A capture's folder under a root: its year and month folder, or the old flat one while that is still there."""
    split, flat = Path(root).joinpath(*shard(capture), capture), Path(root) / capture
    return flat if not split.exists() and flat.exists() else split


_SPLITS = ("", "[0-9][0-9][0-9][0-9]/[0-9][0-9][0-9][0-9]_[0-9][0-9]/", "undated/")


def capture_files(root: Path, before: str, after: str):
    """Every ``<root>/<before>/<capture>/<after>``, with the capture folders in either layout (``before`` may be "")."""
    head = f"{before}/" if before else ""
    for split in _SPLITS:
        yield from Path(root).glob(f"{head}{split}*/{after}")


def library_of(folder: Path) -> str | None:
    """The library (profile) a capture folder belongs to: the folder above its ``captures``; None outside a library."""
    for p in Path(folder).parents:
        if p.name == "captures":
            return p.parent.name
    return None


def report_dir(reports: Path, folder: Path, capture: str) -> Path | None:
    """Where the report of a library capture is; None for a folder outside a library (no profile)."""
    library = library_of(folder)
    if library is None or capture.startswith("."):
        return None
    return capture_folder(Path(reports) / library, capture)
