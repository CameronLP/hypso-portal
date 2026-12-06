"""Captures hidden as bad quality: by an admin for everyone, or by a signed-in person for themselves.

Hidden captures stay in the catalog and can be found: the explorer leaves them out by default and shows them, marked
with the reason, when "Hidden captures" in the Quality filters asks for them. So nothing here takes a capture away from
any response (that is ``Handler.gone_for``); this only keeps the lists.

A site-wide hide belongs to no one admin: any admin may change its reason or show the capture again. Who hid it and who
changed it last are kept (and every change is in the admin log); they stay when that admin leaves (the name becomes NULL).
One's own hides go with the account. Everyone sees the site-wide ones and their reasons, not who (admins do); each person
sees their own.
"""
from __future__ import annotations

import sqlite3
from pathlib import Path

from portal.web.accounts import AccountError

SCHEMA = """
CREATE TABLE IF NOT EXISTS site_hides (capture TEXT PRIMARY KEY, reason TEXT NOT NULL DEFAULT '',
    by INTEGER REFERENCES users(id) ON DELETE SET NULL, time REAL NOT NULL,
    changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL, changed REAL);
CREATE TABLE IF NOT EXISTS own_hides (user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, capture TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '', time REAL NOT NULL, PRIMARY KEY (user, capture));
"""
REASON = 200


class Hides:
    def __init__(self, accounts):
        self.accounts, self.clock = accounts, accounts.clock
        with accounts._db() as db:
            db.executescript(SCHEMA)
            have = {r["name"] for r in db.execute("PRAGMA table_info(site_hides)")}     # made before these were added: added, nothing lost
            for column, kind in (("changed_by", "INTEGER REFERENCES users(id) ON DELETE SET NULL"), ("changed", "REAL")):
                if column not in have:
                    db.execute(f"ALTER TABLE site_hides ADD COLUMN {column} {kind}")

    def lists(self, user: dict | None, gone=frozenset()) -> dict:
        """{"site": {capture: {reason, time[, by, changed_by, changed]}}, "mine": {capture: {reason, time}}}; who, only for admins."""
        admin = bool(user and user.get("role") == "admin")
        with self.accounts._db() as db:
            site = db.execute("SELECT h.capture, h.reason, h.time, h.changed, u.name AS by, v.name AS changed_by FROM site_hides h "
                              "LEFT JOIN users u ON u.id = h.by LEFT JOIN users v ON v.id = h.changed_by").fetchall()
            mine = db.execute("SELECT capture, reason, time FROM own_hides WHERE user = ?", (user["id"],)).fetchall() if user else []
        return {"site": {r["capture"]: {"reason": r["reason"], "time": r["time"], **({"by": r["by"], **({"changed_by": r["changed_by"], "changed": r["changed"]} if r["changed"] else {})} if admin else {})} for r in site if r["capture"] not in gone},
                "mine": {r["capture"]: {"reason": r["reason"], "time": r["time"]} for r in mine if r["capture"] not in gone}}

    def set(self, user: dict, capture, hide, everyone=False, reason="", known=None) -> None:
        """Hide (hide=True) or show again; everyone=True: for all, admins only. known: the captures this person sees."""
        if not isinstance(capture, str) or (known is not None and capture not in known):
            raise AccountError("no such capture")
        if not isinstance(hide, bool) or not isinstance(everyone, bool):
            raise AccountError("hide and everyone: true or false")
        if not isinstance(reason, str):
            raise AccountError("reason: text")
        if everyone and user.get("role") != "admin":
            raise AccountError("only admins hide captures for everyone")
        reason = " ".join(reason.split())[:REASON]
        with self.accounts._db() as db:
            if everyone and hide:
                db.execute("INSERT INTO site_hides (capture, reason, by, time) VALUES (?, ?, ?, ?) ON CONFLICT (capture) DO UPDATE SET "   # any admin: changed, not taken over
                           "reason = excluded.reason, changed_by = excluded.by, changed = excluded.time", (capture, reason, user["id"], self.clock()))
            elif everyone:
                db.execute("DELETE FROM site_hides WHERE capture = ?", (capture,))
            elif hide:
                db.execute("INSERT INTO own_hides (user, capture, reason, time) VALUES (?, ?, ?, ?) ON CONFLICT (user, capture) DO UPDATE SET "
                           "reason = excluded.reason, time = excluded.time", (user["id"], capture, reason, self.clock()))
            else:
                db.execute("DELETE FROM own_hides WHERE user = ? AND capture = ?", (user["id"], capture))


def site_hides(accounts: Path) -> dict:
    """{capture: {reason, time}} hidden for everyone, read without changing the database (for the static copies); {} without one."""
    path = Path(accounts).expanduser()
    if not path.is_file():
        return {}
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    try:
        if not db.execute("SELECT 1 FROM sqlite_master WHERE name = 'site_hides'").fetchone():
            return {}
        return {c: {"reason": r, "time": t} for c, r, t in db.execute("SELECT capture, reason, time FROM site_hides")}
    finally:
        db.close()
