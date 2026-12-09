"""Popular captures: what people have been using lately, for the front page's Popular tab.

Counted from what the portal keeps anyway, nothing new is recorded about anyone:

- downloads: the people (or visitors' addresses as the ledger names them) who downloaded a file of it in the last DAYS
  days (``usage``, kind download; one per person, however many files);
- ratings given in the last DAYS days (``ratings``);
- hearts: in how many people's Favourites it is now (``set_items``; kept without a time, so all of them count).

score = downloads + ratings + 2 x hearts. Only the counts leave the server, never who.
"""
from __future__ import annotations

import sqlite3
import time
from pathlib import Path

DAYS = 30
MOST = 48
HEART = 2


def _count(db, now: float, days: int) -> dict[str, dict]:
    since = now - days * 86400
    out: dict[str, dict] = {}

    def add(rows, key):
        for capture, n in rows:
            if capture:
                out.setdefault(capture, {"downloads": 0, "ratings": 0, "hearts": 0})[key] += n
    have = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    if "usage" in have:
        add(db.execute("SELECT detail, count(DISTINCT who) FROM usage WHERE kind = 'download' AND time >= ? GROUP BY detail", (since,)), "downloads")
    if "ratings" in have:
        add(db.execute("SELECT capture, count(*) FROM ratings WHERE time >= ? GROUP BY capture", (since,)), "ratings")
    if {"sets", "set_items"} <= have:
        add(db.execute("SELECT i.capture, count(*) FROM set_items i JOIN sets s ON s.id = i.collection WHERE s.name = 'Favourites' GROUP BY i.capture"), "hearts")
    return out


def ranked(counts: dict[str, dict], gone=frozenset(), most: int = MOST) -> list[dict]:
    rows = [{"capture": c, **v, "score": v["downloads"] + v["ratings"] + HEART * v["hearts"]} for c, v in counts.items() if c not in gone]
    return sorted((r for r in rows if r["score"] > 0), key=lambda r: (-r["score"], r["capture"]))[:most]


class Popular:
    def __init__(self, accounts):
        self.accounts, self.clock = accounts, accounts.clock

    def list(self, gone=frozenset(), days: int = DAYS) -> list[dict]:
        with self.accounts._db() as db:
            return ranked(_count(db, self.clock(), days), gone)


def popular_list(accounts: Path, days: int = DAYS, now=None) -> list[dict]:
    """The same, read without changing the database (for the static copies); [] without one."""
    path = Path(accounts).expanduser()
    if not path.is_file():
        return []
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        return ranked(_count(db, now or time.time(), days))
    finally:
        db.close()
