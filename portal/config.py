"""Where the portal's data is, from the environment, so that the same code runs in a checkout, a worktree or a container.

``HYPSO_ROOT`` (default ``~/HYPSO``) holds ``catalog/``, ``reports/`` and ``portal/accounts.sqlite``; ``HYPSO_PROD`` is the
hypso-prod tree with ``run_request.sh``, ``queue.sh`` and ``profiles/`` (default: the folder this checkout is in).
Command-line arguments still win over both.
"""
from __future__ import annotations

import os
from pathlib import Path

CODE = Path(__file__).resolve().parents[1]                 # this checkout: site/, src/, demo/


def root() -> Path:
    return Path(os.environ.get("HYPSO_ROOT") or "~/HYPSO").expanduser()


def tree() -> Path:
    return Path(os.environ.get("HYPSO_PROD") or CODE.parent).expanduser()


def catalog() -> Path:
    return root() / "catalog"


def reports() -> Path:
    return root() / "reports"


def accounts() -> Path:
    return root() / "portal" / "accounts.sqlite"
