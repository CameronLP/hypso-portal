"""Names and places that the web server and the makers share: where a capture's analysis is, and what marks it finished."""
from __future__ import annotations

from pathlib import Path

MARKER, PAGE = "report.json", "page.json"         # MARKER: the analysis is finished (it names its sources); PAGE: what the site shows


def report_dir(reports: Path, folder: Path, capture: str) -> Path | None:
    """Where the report of a library capture is; None for a folder outside a library (no profile)."""
    folder = Path(folder)
    if folder.parent.name != "captures" or capture.startswith("."):
        return None
    return Path(reports) / folder.parent.parent.name / capture
