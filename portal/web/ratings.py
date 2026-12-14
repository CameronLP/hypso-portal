"""Ratings of captures by users (TODO 63). Favourites (64) are a private dataset, "Favourites": see Accounts.favourites.

A rating is what a signed-in person thinks of a capture: 1 to 5 stars and a short note (clouds, glint, striping, a useful
scene). One per person and capture, changed or taken back at any time. Everyone sees, per capture, the average of all
ratings and their number, and the notes without who wrote them; each person also sees their own.

They are in the accounts database and go with the account. Captures that someone may not see (hidden datasets) are left
out of what they are given, and cannot be rated by them.
"""
from __future__ import annotations

from portal.web.accounts import AccountError

SCHEMA = """
CREATE TABLE IF NOT EXISTS ratings (user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, capture TEXT NOT NULL,
    stars INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', time REAL NOT NULL, PRIMARY KEY (user, capture));
CREATE INDEX IF NOT EXISTS ratings_capture ON ratings (capture);
"""
NOTE = 300
NOTES_SHOWN = 100


class Ratings:
    def __init__(self, accounts):
        self.accounts, self.clock = accounts, accounts.clock
        with accounts._db() as db:
            db.executescript(SCHEMA)

    # ---- ratings
    def summary(self, gone=frozenset()) -> dict:
        """{capture: [average, number]} of all rated captures."""
        with self.accounts._db() as db:
            rows = db.execute("SELECT capture, avg(stars) AS a, count(*) AS n FROM ratings GROUP BY capture").fetchall()
        return {r["capture"]: [round(r["a"], 2), r["n"]] for r in rows if r["capture"] not in gone}

    def mine(self, user: dict) -> dict:
        with self.accounts._db() as db:
            return {r["capture"]: r["stars"] for r in db.execute("SELECT capture, stars FROM ratings WHERE user = ?", (user["id"],))}

    def of(self, capture: str, user: dict | None) -> dict:
        """One capture: average, number, the notes (without names, newest first) and one's own."""
        with self.accounts._db() as db:
            rows = db.execute("SELECT user, stars, note, time FROM ratings WHERE capture = ? ORDER BY time DESC", (capture,)).fetchall()
        own = next(({"stars": r["stars"], "note": r["note"]} for r in rows if user and r["user"] == user["id"]), None)
        return {"capture": capture, "average": round(sum(r["stars"] for r in rows) / len(rows), 2) if rows else None, "count": len(rows),
                "stars": {str(k): sum(r["stars"] == k for r in rows) for k in range(1, 6)},
                "notes": [{"stars": r["stars"], "note": r["note"], "time": r["time"], "mine": bool(user and r["user"] == user["id"])} for r in rows if r["note"]][:NOTES_SHOWN],
                "mine": own}

    def rate(self, user: dict, capture, stars, note="", known=None) -> None:
        """stars 1 to 5; 0 takes one's rating back. known: the captures this person sees."""
        if not isinstance(capture, str) or (known is not None and capture not in known):
            raise AccountError("no such capture")
        if not isinstance(stars, int) or isinstance(stars, bool) or not 0 <= stars <= 5:
            raise AccountError("stars: 1 to 5, or 0 to take it back")
        if not isinstance(note, str):
            raise AccountError("note: text")
        with self.accounts._db() as db:
            if stars == 0:
                db.execute("DELETE FROM ratings WHERE user = ? AND capture = ?", (user["id"], capture))
            else:
                db.execute("INSERT INTO ratings (user, capture, stars, note, time) VALUES (?, ?, ?, ?, ?) ON CONFLICT (user, capture) DO UPDATE SET "
                           "stars = excluded.stars, note = excluded.note, time = excluded.time", (user["id"], capture, stars, note.strip()[:NOTE], self.clock()))

    def my_data(self, user: dict) -> dict:
        with self.accounts._db() as db:
            rated = [dict(r) for r in db.execute("SELECT capture, stars, note, time FROM ratings WHERE user = ?", (user["id"],))]
        return {"ratings": rated}
