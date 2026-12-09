"""Featured captures: the front page's own choice, kept by admins and members, in the order they set.

Everyone sees the list (the captures and a short note); admins and members add, remove, write the note and put them in
order. Who added one is kept for admins (NULL once that person is gone). A capture that is no longer there, or that
someone may not see, is left out of what they get, never taken out of the list.
"""
from __future__ import annotations

import sqlite3
from pathlib import Path

from portal.web.accounts import AccountError

SCHEMA = """
CREATE TABLE IF NOT EXISTS featured (capture TEXT PRIMARY KEY, note TEXT NOT NULL DEFAULT '', pos REAL NOT NULL,
    by INTEGER REFERENCES users(id) ON DELETE SET NULL, time REAL NOT NULL);
"""
NOTE = 300
def may_feature(user: dict | None) -> bool:
    """With the permission feature (admins have every permission)."""
    return bool(user and "feature" in user.get("permissions", ()))


class Featured:
    def __init__(self, accounts):
        self.accounts, self.clock = accounts, accounts.clock
        with accounts._db() as db:
            db.executescript(SCHEMA)

    def list(self, user: dict | None = None, gone=frozenset()) -> list[dict]:
        """[{capture, note, time[, by]}] in their order; who added it, only for admins."""
        admin = bool(user and user.get("role") == "admin")
        with self.accounts._db() as db:
            rows = db.execute("SELECT f.capture, f.note, f.time, u.name AS by FROM featured f LEFT JOIN users u ON u.id = f.by ORDER BY f.pos, f.time").fetchall()
        return [{"capture": r["capture"], "note": r["note"], "time": r["time"], **({"by": r["by"]} if admin else {})} for r in rows if r["capture"] not in gone]

    def set(self, user: dict, capture, on, note="", known=None) -> None:
        """Feature (on=True, at the end, or its note changed) or not any more. known: the captures this person sees."""
        if not may_feature(user):
            raise AccountError("only admins and members choose the featured captures")
        if not isinstance(capture, str) or (known is not None and capture not in known):
            raise AccountError("no such capture")
        if not isinstance(on, bool) or not isinstance(note, str):
            raise AccountError("on: true or false; note: text")
        note = " ".join(note.split())[:NOTE]
        with self.accounts._db() as db:
            if not on:
                db.execute("DELETE FROM featured WHERE capture = ?", (capture,))
                return
            last = db.execute("SELECT max(pos) FROM featured").fetchone()[0]
            db.execute("INSERT INTO featured (capture, note, pos, by, time) VALUES (?, ?, ?, ?, ?) ON CONFLICT (capture) DO UPDATE SET note = excluded.note",
                       (capture, note, (last or 0) + 1, user["id"], self.clock()))

    def order(self, user: dict, captures) -> None:
        """Put them in this order; the featured ones not named keep their place after these."""
        if not may_feature(user):
            raise AccountError("only admins and members choose the featured captures")
        if not isinstance(captures, list) or not all(isinstance(c, str) for c in captures):
            raise AccountError("captures: a list of names")
        with self.accounts._db() as db:
            have = [r["capture"] for r in db.execute("SELECT capture FROM featured ORDER BY pos, time")]
            named = [c for c in dict.fromkeys(captures) if c in have]
            for i, c in enumerate(named + [c for c in have if c not in named]):
                db.execute("UPDATE featured SET pos = ? WHERE capture = ?", (i + 1, c))


def featured_list(accounts: Path) -> list[dict]:
    """[{capture, note}] in order, read without changing the database (for the static copies); [] without one."""
    path = Path(accounts).expanduser()
    if not path.is_file():
        return []
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name = 'featured'").fetchone():
            return []
        return [{"capture": c, "note": n} for c, n in db.execute("SELECT capture, note FROM featured ORDER BY pos, time")]
    finally:
        db.close()
