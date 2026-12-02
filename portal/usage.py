"""What people use of the portal's resources: processing and downloads (TODO 44).

One ledger (table ``usage`` in the accounts database) for both, a line for every processing run started and every data file
served, and for credits granted, refunds and corrections. Lines are never changed or deleted, corrections are new lines,
so a statement made again later is the same; they stay when an account is removed (the name is kept, the account is not).

Limits, all 0 at first (no limit, free), set by admins in Management, Usage, with overrides per person:

- quota: processing units (captures x methods) and GB downloaded within the last ``usage_period_days`` days, and a cooldown
  in minutes between two processing runs of the same person;
- credits: a balance per person that admins grant; a processing unit and a GB cost ``price_process_unit`` and
  ``price_download_gb`` credits, and are refused when the balance is too small (checked only when the price is above 0).

Admins are not limited (they are metered like everyone). Processing is charged to whoever made the request, when it starts;
the captures that fail are given back when the run ends. Over the allocation, processing that its person starts directly
(permission process) becomes a request; who approves may start a request over its person's allocation (they are asked first). Statements per person and month are statements only, not invoices.
"""
from __future__ import annotations

import calendar
import re
import time

from portal.accounts import AccountError



class OverAllocation(AccountError):
    """A processing run over its person's quota, cooldown or credits."""


SCHEMA = """
CREATE TABLE IF NOT EXISTS usage (id INTEGER PRIMARY KEY, time REAL NOT NULL, user INTEGER, who TEXT NOT NULL, kind TEXT NOT NULL,
    units REAL NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0, captures INTEGER NOT NULL DEFAULT 0, credits REAL NOT NULL DEFAULT 0,
    ref TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', by TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS usage_who_time ON usage (who, time);
CREATE TABLE IF NOT EXISTS usage_limits (user INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, quota_process_units INTEGER, quota_download_gb INTEGER);
"""
KINDS = {"process": "Processing", "download": "Download", "grant": "Credits granted", "refund": "Refund", "adjust": "Correction"}
SETTINGS = {                                    # default, largest; 0: no limit, or free
    "usage_period_days": (7, 366),              # the quota counts what was used within these days
    "quota_process_units": (0, 10_000_000),     # processing units (captures x methods) in the period
    "quota_download_gb": (0, 10_000_000),       # GB downloaded in the period
    "process_cooldown_min": (0, 10080),         # minutes between two processing runs of one person
    "price_process_unit": (0, 1_000_000),       # credits a processing unit
    "price_download_gb": (0, 1_000_000),        # credits a GB downloaded
}
PERSONAL = ("quota_process_units", "quota_download_gb")
GB = 1e9
MONTH = re.compile(r"(\d{4})-(\d{2})")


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
        """Whether any quota, cooldown or price is set (also a person's own quota): then the site asks before a download."""
        s = self.settings()
        with self.accounts._db() as db:
            own = db.execute("SELECT 1 FROM usage_limits WHERE quota_process_units OR quota_download_gb LIMIT 1").fetchone()
        return bool(own) or any(s[k] for k in SETTINGS if k != "usage_period_days")

    def set_settings(self, values: dict) -> dict:
        clean = {k: _number(k, values.get(k), SETTINGS[k][1]) for k in SETTINGS if k in values}
        if not clean or None in clean.values():
            raise AccountError("settings: " + ", ".join(SETTINGS))
        if clean.get("usage_period_days") == 0:
            raise AccountError("the period is at least one day")
        with self.accounts._db() as db:
            db.executemany("INSERT INTO options (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", clean.items())
        return clean

    def set_limits(self, name: str, values: dict) -> None:
        """A person's own quota; None: the default holds."""
        clean = {k: _number(k, values.get(k), SETTINGS[k][1]) for k in PERSONAL}
        with self.accounts._db() as db:
            row = db.execute("SELECT id FROM users WHERE name = ?", (name,)).fetchone()
            if row is None:
                raise AccountError(f"no account {name}")
            db.execute("INSERT INTO usage_limits (user, quota_process_units, quota_download_gb) VALUES (?, ?, ?) ON CONFLICT (user) DO UPDATE SET "
                       "quota_process_units = excluded.quota_process_units, quota_download_gb = excluded.quota_download_gb",
                       (row["id"], clean["quota_process_units"], clean["quota_download_gb"]))

    def _own(self, db, name: str) -> dict:
        row = db.execute("SELECT l.quota_process_units, l.quota_download_gb FROM usage_limits l JOIN users u ON u.id = l.user WHERE u.name = ?", (name,)).fetchone()
        return {k: row[k] for k in PERSONAL} if row else {k: None for k in PERSONAL}

    # ---- the ledger
    def record(self, who: str, kind: str, *, units=0.0, bytes=0, captures=0, credits=0.0, ref="", detail="", by="") -> None:  # noqa: A002
        if kind not in KINDS:
            raise AccountError("no such kind of usage")
        with self.accounts._db() as db:
            row = db.execute("SELECT id FROM users WHERE name = ?", (who,)).fetchone()
            db.execute("INSERT INTO usage (time, user, who, kind, units, bytes, captures, credits, ref, detail, by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                       (self.clock(), row and row["id"], who, kind, float(units), int(bytes), int(captures), float(credits), str(ref)[:200], str(detail)[:500], by))

    def lines(self, who: str | None = None, since: float | None = None, until: float | None = None, limit: int | None = None) -> list[dict]:
        where, args = [], []
        for clause, value in (("who = ?", who), ("time >= ?", since), ("time < ?", until)):
            if value is not None:
                where.append(clause)
                args.append(value)
        sql = "SELECT * FROM usage" + (" WHERE " + " AND ".join(where) if where else "") + " ORDER BY time DESC, id DESC" + (f" LIMIT {int(limit)}" if limit else "")
        with self.accounts._db() as db:
            return [dict(r) for r in db.execute(sql, args)]

    def balance(self, who: str, until: float | None = None) -> float:
        with self.accounts._db() as db:
            return db.execute("SELECT coalesce(sum(credits), 0) FROM usage WHERE who = ? AND time < ?", (who, until if until is not None else 1e18)).fetchone()[0]

    def used(self, who: str, since: float, until: float | None = None) -> dict:
        """Processing units, bytes and captures downloaded (each capture once), processing runs."""
        with self.accounts._db() as db:
            row = db.execute("SELECT coalesce(sum(CASE WHEN kind IN ('process', 'refund') THEN units END), 0) AS units, "
                             "coalesce(sum(CASE WHEN kind = 'download' THEN bytes END), 0) AS bytes, "
                             "count(DISTINCT CASE WHEN kind = 'download' THEN ref END) AS files, "
                             "count(CASE WHEN kind = 'process' THEN 1 END) AS runs "
                             "FROM usage WHERE who = ? AND time >= ? AND time < ?", (who, since, until if until is not None else 1e18)).fetchone()
            captures = db.execute("SELECT count(DISTINCT detail) FROM usage WHERE who = ? AND kind = 'download' AND time >= ? AND time < ?",
                                  (who, since, until if until is not None else 1e18)).fetchone()[0]          # a download's detail is its capture
        return {"units": row["units"], "bytes": row["bytes"], "files": row["files"], "captures": captures, "runs": row["runs"]}

    # ---- what a person may still use
    def allowance(self, user: dict | None) -> dict:
        s = self.settings()
        since = self.clock() - s["usage_period_days"] * 86400
        out = {"period_days": s["usage_period_days"], "prices": {"process_unit": s["price_process_unit"], "download_gb": s["price_download_gb"]},
               "exempt": bool(user and user.get("role") == "admin")}
        if not user:
            return out | {"used": None, "quota": None, "balance": None, "cooldown_until": 0}
        with self.accounts._db() as db:
            own = self._own(db, user["name"])
            last = db.execute("SELECT max(time) FROM usage WHERE who = ? AND kind = 'process'", (user["name"],)).fetchone()[0]
        quota = {k: own[k] if own[k] is not None else s[k] for k in PERSONAL}
        wait = s["process_cooldown_min"] * 60
        return out | {"used": self.used(user["name"], since), "quota": {"process_units": quota["quota_process_units"], "download_gb": quota["quota_download_gb"]},
                      "own": own, "balance": self.balance(user["name"]), "cooldown_until": last + wait if last and wait and last + wait > self.clock() else 0}

    def check_download(self, user: dict | None, size: int) -> None:
        """Before a data file is served: refused when the quota or the credits do not allow it."""
        s = self.settings()
        if user is None:
            if s["price_download_gb"]:
                raise AccountError("downloads cost credits: sign in")
            return
        a = self.allowance(user)
        if a["exempt"]:
            return
        gb = a["quota"]["download_gb"]
        if gb and a["used"]["bytes"] + size > gb * GB:
            raise AccountError(f"over your download quota: {gb} GB in {a['period_days']} days ({a['used']['bytes'] / GB:.2f} GB used)")
        cost = size / GB * s["price_download_gb"]
        if cost and a["balance"] < cost:
            raise AccountError(f"not enough credits: this file costs {cost:.2f}, your balance is {a['balance']:.2f}")

    def check_process(self, who: dict, units: float) -> None:
        """Before a processing run of this person (the requester) starts."""
        a = self.allowance(who)
        if a["exempt"]:
            return
        if a["cooldown_until"]:
            raise OverAllocation(f"{who['name']} has to wait until {time.strftime('%Y-%m-%d %H:%M UTC', time.gmtime(a['cooldown_until']))} between two processing runs")
        q = a["quota"]["process_units"]
        if q and a["used"]["units"] + units > q:
            raise OverAllocation(f"over the processing quota of {who['name']}: {q} units in {a['period_days']} days ({a['used']['units']:g} used, {units:g} asked)")
        cost = units * a["prices"]["process_unit"]
        if cost and a["balance"] < cost:
            raise OverAllocation(f"not enough credits for {who['name']}: this run costs {cost:g}, the balance is {a['balance']:g}")

    def charge_process(self, who: str, units: float, captures: int, ref: str, by: str) -> None:
        self.record(who, "process", units=units, captures=captures, credits=-units * self.settings()["price_process_unit"], ref=ref, by=by)

    def refund_process(self, who: str, captures: int | None, ref: str, detail: str) -> None:
        """Captures of a run that were not processed (None: all of them): their units and credits back, as they were charged.
        At most what the last charge of that run still holds; a run is followed to its end once, so this is not given twice."""
        with self.accounts._db() as db:
            row = db.execute("SELECT id, units, captures, credits FROM usage WHERE who = ? AND kind = 'process' AND ref = ? ORDER BY time DESC, id DESC LIMIT 1", (who, ref)).fetchone()
            if row is None or row["captures"] <= 0:
                return
            back = db.execute("SELECT coalesce(-sum(captures), 0) FROM usage WHERE who = ? AND kind = 'refund' AND ref = ? AND id > ?", (who, ref, row["id"])).fetchone()[0]
        n = min(row["captures"] - back, row["captures"] if captures is None else captures)
        if n <= 0:
            return
        share = n / row["captures"]
        self.record(who, "refund", units=-row["units"] * share, captures=-n, credits=-row["credits"] * share, ref=ref, detail=detail, by="(automatic)")

    def charge_download(self, who: str, ref: str, capture: str, size: int) -> None:
        """ref: dataset/capture/file; the detail is the capture, to count captures once."""
        self.record(who, "download", bytes=size, captures=1, credits=-size / GB * self.settings()["price_download_gb"], ref=ref, detail=capture)

    def grant(self, admin: str, name: str, credits, note: str) -> None:
        if not isinstance(credits, (int, float)) or isinstance(credits, bool) or not -1e9 < credits < 1e9 or credits == 0:
            raise AccountError("credits: a number, negative to take some away")
        with self.accounts._db() as db:
            if db.execute("SELECT 1 FROM users WHERE name = ?", (name,)).fetchone() is None:
                raise AccountError(f"no account {name}")
        self.record(name, "grant" if credits > 0 else "adjust", credits=credits, detail=(note or "")[:500], by=admin)

    # ---- reports
    def people(self) -> list[dict]:
        """Everyone with an account or with usage: this period, this month, balance and limits."""
        s, now = self.settings(), self.clock()
        since, month = now - s["usage_period_days"] * 86400, self.month_range(time.strftime("%Y-%m", time.gmtime(now)))[0]
        with self.accounts._db() as db:
            names = [r[0] for r in db.execute("SELECT name FROM users UNION SELECT who FROM usage ORDER BY 1")]
            known = {r[0] for r in db.execute("SELECT name FROM users")}
            own = {n: self._own(db, n) for n in names}
        return [{"name": n, "account": n in known, "period": self.used(n, since), "month": self.used(n, month), "balance": self.balance(n), "own": own[n]} for n in names]

    @staticmethod
    def month_range(month: str) -> tuple[float, float]:
        m = MONTH.fullmatch(month or "")
        if not m or not 1 <= int(m[2]) <= 12:
            raise AccountError("a month as YYYY-MM")
        y, n = int(m[1]), int(m[2])
        return calendar.timegm((y, n, 1, 0, 0, 0)), calendar.timegm((y + n // 12, n % 12 + 1, 1, 0, 0, 0))

    def months(self, who: str) -> list[str]:
        with self.accounts._db() as db:
            return [r[0] for r in db.execute("SELECT DISTINCT strftime('%Y-%m', time, 'unixepoch') FROM usage WHERE who = ? ORDER BY 1 DESC", (who,))]

    def statement(self, who: str, month: str) -> dict:
        """A statement (not an invoice) of one person and month: the lines, totals, and the balance before and after."""
        start, end = self.month_range(month)
        lines = sorted(self.lines(who, start, end), key=lambda r: (r["time"], r["id"]))
        opening, closing = self.balance(who, start), self.balance(who, end)
        totals = {k: sum(r["credits"] for r in lines if r["kind"] == k) for k in KINDS}
        return {"reference": f"STMT-{month.replace('-', '')}-{who}", "who": who, "month": month, "from": start, "to": end, "made": self.clock(),
                "opening": opening, "closing": closing, "totals": totals, "used": self.used(who, start, end), "lines": lines, "kinds": KINDS}
