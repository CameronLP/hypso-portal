"""What people use of the portal's resources: processing and downloads (TODO 44).

One ledger (table ``usage`` in the accounts database) for both, a line for every processing run started and every data file
served, and refunds of processing that did not happen. Lines are never changed or deleted; they stay when an account is
removed (the name is kept, the account is not).

Two separate allocations, all 0 at first (no limit), set by admins in Management, Usage, with own quotas per person:

- processing: units (captures x methods) within the last ``process_period_days`` days, and a wait in minutes between two
  processing runs of the same person;
- downloads: GB of data files within the last ``download_period_days`` days.

Admins are not limited (they are recorded like everyone). Processing is counted for whoever made the request, when it starts;
the captures that fail are given back when the run ends. Over the allocation, processing that its person starts directly
(permission process) becomes a request; who approves may start a request over its person's allocation (they are asked first).

Credits, prices and statements were here in the first version (hypso-portal commit 4c5873c) and were taken out: see TODO.md.
The ``credits`` column of the table is kept, unused.
"""
from __future__ import annotations

import calendar
import time

from portal.web.accounts import AccountError


class OverAllocation(AccountError):
    """A processing run over its person's quota or wait."""


SCHEMA = """
CREATE TABLE IF NOT EXISTS usage (id INTEGER PRIMARY KEY, time REAL NOT NULL, user INTEGER, who TEXT NOT NULL, kind TEXT NOT NULL,
    units REAL NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0, captures INTEGER NOT NULL DEFAULT 0, credits REAL NOT NULL DEFAULT 0,
    ref TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', by TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS usage_who_time ON usage (who, time);
CREATE TABLE IF NOT EXISTS usage_limits (user INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, quota_process_units INTEGER, quota_download_gb INTEGER);
"""
KINDS = {"process": "Processing", "download": "Download", "refund": "Given back"}
SETTINGS = {                                    # default, largest; 0: no limit
    "quota_process_units": (0, 10_000_000),     # processing units (captures x methods) in the processing period
    "process_period_days": (7, 366),
    "process_cooldown_min": (0, 10080),         # minutes between two processing runs of one person
    "quota_download_gb": (0, 10_000_000),       # GB downloaded in the download period
    "download_period_days": (7, 366),
}
PERIODS = ("process_period_days", "download_period_days")
PERSONAL = ("quota_process_units", "quota_download_gb")
GB = 1e9


def _number(name: str, value, most: int):
    if value is None:
        return None
    if not isinstance(value, int) or isinstance(value, bool) or not 0 <= value <= most:
        raise AccountError(f"{name}: a whole number from 0 to {most}")
    return value


class Usage:
    def __init__(self, accounts):
        self.accounts, self.clock = accounts, accounts.clock
        with accounts._db() as db:
            db.executescript(SCHEMA)

    # ---- settings and limits
    def settings(self) -> dict:
        with self.accounts._db() as db:
            kept = {r["name"]: r["value"] for r in db.execute("SELECT name, value FROM options")}
        return {k: kept.get(k, v[0]) for k, v in SETTINGS.items()}

    def limited(self) -> bool:
        """Whether a download quota is set (also a person's own): then the site asks before a download."""
        with self.accounts._db() as db:
            own = db.execute("SELECT 1 FROM usage_limits WHERE quota_download_gb LIMIT 1").fetchone()
        return bool(own) or bool(self.settings()["quota_download_gb"])

    def set_settings(self, values: dict) -> dict:
        clean = {k: _number(k, values.get(k), SETTINGS[k][1]) for k in SETTINGS if k in values}
        if not clean or None in clean.values():
            raise AccountError("settings: " + ", ".join(SETTINGS))
        if any(clean.get(k) == 0 for k in PERIODS):
            raise AccountError("a period is at least one day")
        with self.accounts._db() as db:
            db.executemany("INSERT INTO options (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", clean.items())
        return clean

    def set_limits(self, name: str, values: dict) -> None:
        """A person's own quotas; None: the default holds."""
        clean = {k: _number(k, values.get(k), SETTINGS[k][1]) for k in PERSONAL}
        with self.accounts._db() as db:
            row = db.execute("SELECT id FROM users WHERE name = ? COLLATE NOCASE", (name,)).fetchone()
            if row is None:
                raise AccountError(f"no account {name}")
            db.execute("INSERT INTO usage_limits (user, quota_process_units, quota_download_gb) VALUES (?, ?, ?) ON CONFLICT (user) DO UPDATE SET "
                       "quota_process_units = excluded.quota_process_units, quota_download_gb = excluded.quota_download_gb",
                       (row["id"], clean["quota_process_units"], clean["quota_download_gb"]))

    def _own(self, db, name: str) -> dict:
        row = db.execute("SELECT l.quota_process_units, l.quota_download_gb FROM usage_limits l JOIN users u ON u.id = l.user WHERE u.name = ? COLLATE NOCASE", (name,)).fetchone()
        return {k: row[k] for k in PERSONAL} if row else {k: None for k in PERSONAL}

    # ---- the ledger
    def record(self, who: str, kind: str, *, units=0.0, bytes=0, captures=0, ref="", detail="", by="") -> None:  # noqa: A002
        if kind not in KINDS:
            raise AccountError("no such kind of usage")
        with self.accounts._db() as db:
            row = db.execute("SELECT id FROM users WHERE name = ? COLLATE NOCASE", (who,)).fetchone()
            db.execute("INSERT INTO usage (time, user, who, kind, units, bytes, captures, ref, detail, by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                       (self.clock(), row and row["id"], who, kind, float(units), int(bytes), int(captures), str(ref)[:200], str(detail)[:500], by))

    def lines(self, who: str | None = None, limit: int | None = None) -> list[dict]:
        sql = ("SELECT id, time, who, kind, units, bytes, captures, ref, detail, by FROM usage" + (" WHERE who = ?" if who is not None else "")
               + " ORDER BY time DESC, id DESC" + (f" LIMIT {int(limit)}" if limit else ""))
        with self.accounts._db() as db:
            return [dict(r) for r in db.execute(sql, () if who is None else (who,))]

    def used(self, who: str, since: float, until: float | None = None) -> dict:
        """Processing units and runs, bytes, files and captures downloaded (each capture once)."""
        until = until if until is not None else 1e18
        with self.accounts._db() as db:
            row = db.execute("SELECT coalesce(sum(CASE WHEN kind IN ('process', 'refund') THEN units END), 0) AS units, "
                             "coalesce(sum(CASE WHEN kind = 'download' THEN bytes END), 0) AS bytes, "
                             "count(DISTINCT CASE WHEN kind = 'download' THEN ref END) AS files, "
                             "count(DISTINCT CASE WHEN kind = 'download' THEN detail END) AS captures, "      # a download's detail is its capture
                             "count(CASE WHEN kind = 'process' THEN 1 END) AS runs "
                             "FROM usage WHERE who = ? AND time >= ? AND time < ?", (who, since, until)).fetchone()
        return dict(row)

    # ---- what a person may still use
    def allowance(self, user: dict | None) -> dict:
        s, now = self.settings(), self.clock()
        out = {"process_days": s["process_period_days"], "download_days": s["download_period_days"], "cooldown_min": s["process_cooldown_min"],
               "exempt": bool(user and user.get("role") == "admin")}
        if not user:
            return out | {"process": None, "download": None, "quota": None, "own": None, "cooldown_until": 0}
        with self.accounts._db() as db:
            own = self._own(db, user["name"])
            last = db.execute("SELECT max(time) FROM usage WHERE who = ? AND kind = 'process'", (user["name"],)).fetchone()[0]
        quota = {k: own[k] if own[k] is not None else s[k] for k in PERSONAL}
        wait = s["process_cooldown_min"] * 60
        return out | {"process": self.used(user["name"], now - s["process_period_days"] * 86400), "download": self.used(user["name"], now - s["download_period_days"] * 86400),
                      "quota": {"process_units": quota["quota_process_units"], "download_gb": quota["quota_download_gb"]}, "own": own,
                      "cooldown_until": last + wait if last and wait and last + wait > now else 0}

    def check_download(self, user: dict | None, size: int) -> None:
        """Before a data file is served: refused over the download quota. Visitors have none."""
        if user is None:
            return
        a = self.allowance(user)
        gb = a["quota"]["download_gb"]
        if not a["exempt"] and gb and a["download"]["bytes"] + size > gb * GB:
            raise AccountError(f"over your download quota: {gb} GB in {a['download_days']} days ({a['download']['bytes'] / GB:.2f} GB used)")

    def check_process(self, who: dict, units: float) -> None:
        """Before a processing run of this person (the requester) starts."""
        a = self.allowance(who)
        if a["exempt"]:
            return
        if a["cooldown_until"]:
            raise OverAllocation(f"{who['name']} has to wait until {time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime(a['cooldown_until']))} between two processing runs")
        q = a["quota"]["process_units"]
        if q and a["process"]["units"] + units > q:
            raise OverAllocation(f"over the processing quota of {who['name']}: {q} units in {a['process_days']} days ({a['process']['units']:g} used, {units:g} asked)")

    def charge_process(self, who: str, units: float, captures: int, ref: str, by: str) -> None:
        self.record(who, "process", units=units, captures=captures, ref=ref, by=by)

    def refund_process(self, who: str, captures: int | None, ref: str, detail: str) -> None:
        """Captures of a run that were not processed (None: all of them): their units back, as they were counted.
        At most what the last charge of that run still holds; a run is followed to its end once, so this is not given twice."""
        with self.accounts._db() as db:
            row = db.execute("SELECT id, units, captures FROM usage WHERE who = ? AND kind = 'process' AND ref = ? ORDER BY time DESC, id DESC LIMIT 1", (who, ref)).fetchone()
            if row is None or row["captures"] <= 0:
                return
            back = db.execute("SELECT coalesce(-sum(captures), 0) FROM usage WHERE who = ? AND kind = 'refund' AND ref = ? AND id > ?", (who, ref, row["id"])).fetchone()[0]
        n = min(row["captures"] - back, row["captures"] if captures is None else captures)
        if n > 0:
            self.record(who, "refund", units=-row["units"] * n / row["captures"], captures=-n, ref=ref, detail=detail, by="(automatic)")

    def charge_download(self, who: str, ref: str, capture: str, size: int) -> None:
        """ref: dataset/capture/file; the detail is the capture, to count captures once."""
        self.record(who, "download", bytes=size, captures=1, ref=ref, detail=capture)

    # ---- for admins
    def people(self) -> list[dict]:
        """Everyone with an account or with usage: in each period, this month, and own quotas."""
        s, now = self.settings(), self.clock()
        t = time.gmtime(now)
        month = calendar.timegm((t.tm_year, t.tm_mon, 1, 0, 0, 0))
        with self.accounts._db() as db:
            names = [r[0] for r in db.execute("SELECT name FROM users UNION SELECT who FROM usage ORDER BY 1")]
            known = {r[0] for r in db.execute("SELECT name FROM users")}
            own = {n: self._own(db, n) for n in names}
        return [{"name": n, "account": n in known, "process": self.used(n, now - s["process_period_days"] * 86400), "download": self.used(n, now - s["download_period_days"] * 86400),
                 "month": self.used(n, month), "own": own[n]} for n in names]
