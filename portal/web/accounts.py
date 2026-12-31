"""User accounts of the portal: ``python -m portal.accounts invite|list|permissions|disable|enable|reset|requests|decide ...``.

Accounts exist by invitation only: ``invite NAME`` prints a one-time link with which that person sets their own password, so
nobody else ever knows it. Kept: name (its capitals as given; unique ignoring case), kind (user or admin), permissions,
scrypt hash of the password, sessions (only their hashes), saved orders, requests, messages, and what the person chooses to
write into their profile and settings. What an account may do is only its permissions (PERMISSIONS), given one by one; admin gives
everything. Among them: approving processing or target requests (told of new ones, approves
or denies them) and publishing datasets (visible to everyone), as admins may.
"""
from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import threading
import time
from pathlib import Path
from portal.common import config, mail

ROLES = ("user", "admin")       # two kinds of account (2026-12-07); what a user may do is its permissions, nothing else


# What a person may do: named permissions, given one by one, and nothing else (2026-12-07: no roles or templates). The
# permission admin gives everything, the management too; an account with it is an admin, any other a user. Stored in
# users.permissions; role (user or admin), approves, publishes and starts are kept in step for older code.
PERMISSIONS = {"view": "look at captures", "download": "download files", "order": "order captures", "servers": "open captures on the HYPSO capture servers (links to their folders)", "request": "request targets and processing",
               "datasets": "make datasets", "feature": "choose the captures featured on the main page", "publish": "show own datasets to everyone", "approve_processing": "approve processing requests",
               "approve_target": "approve target requests", "start_processing": "start approved processing",
               "process": "put processing straight into the queue without approval, within one's allocation",
               "process_now": "process directly at once, beside the queue, and give processing the Urgent priority",
               "choose_setup": "choose the processing setup (otherwise the default setup, set in Administration)",
               "ac_polymer": "process with POLYMER (slow: several minutes a capture)",
               "ac_acolite": "process with ACOLITE (slow: about ten minutes a capture)",
               "ac_toybox": "process with toybox (experimental neural-network correction)",
               "reprocess": "process captures again that were processed here before or failed (without approval)",
               "experimental": "make and remove experimental L2 slots (exp-<name>) to compare processing",
               "queue": "manage the processing queue: pause, stop, resume, take jobs out",
               "setups": "add, change and delete processing setups (the profiles of datasets and requests)",
               "insitu": "look for a capture's in-situ matchups again (Validation), asking AERONET-OC again for its days",
               "admin": "everything: accounts, all requests, logs, settings"}
NEW_PERMISSIONS = ("view", "download")      # a new account's, unless others are given (invitations, approved requests)
SIGNIN_PERMISSIONS = ("view", "download", "order", "request", "choose_setup", "datasets", "feature")   # the first sign-in by an institution's mailed link
ASKABLE = tuple(k for k in PERMISSIONS if k != "admin")                     # what may be asked for in the portal
_OLD_ROLES = {"viewer": ("view",), "downloader": ("view", "download"), "member": ("view", "download", "order", "request", "datasets", "feature"),
              "admin": ("admin",)}                                            # only to read accounts and requests from before


def effective(permissions) -> set:
    """What the permissions allow: admin allows everything."""
    given = set(permissions)
    return set(PERMISSIONS) if "admin" in given else given


def role_of(permissions) -> str:
    """The kind of account: admin with the admin permission, else user."""
    return "admin" if "admin" in set(permissions) else "user"


RENAMED = {"urgent": "process_now"}         # 2026-12-07: the permission urgent went into process_now


def renamed(permissions) -> list:
    """Permissions with the old names as the new ones (an account request or invitation from before)."""
    return list(dict.fromkeys(RENAMED.get(p, p) for p in permissions))


def permission_list(value) -> list:
    """Permissions from a list or a space-separated text, checked, in their order."""
    given = value.split() if isinstance(value, str) else value
    given = renamed(given) if isinstance(given, (list, tuple, set)) else given
    if not isinstance(given, (list, tuple, set)) or any(p not in PERMISSIONS for p in given):
        raise AccountError("permissions: " + ", ".join(PERMISSIONS))
    return sorted(set(given), key=list(PERMISSIONS).index)


def from_role(role: str, approves: str = "", publishes=0, starts=0) -> set:
    """The permissions of an account made before them (role and flags): nobody gains or loses anything."""
    return (set(_OLD_ROLES.get(role, _OLD_ROLES["viewer"])) | {f"approve_{k}" for k in (approves or "").split()}
            | ({"publish"} if publishes else set()) | ({"start_processing"} if starts else set()))


def split_permissions(permissions) -> list:
    """Old permissions as the split of 2026-12-07, keeping what each account could do: process (then also at once, and
    choosing the setup) gives process, process_now and choose_setup; urgent becomes process_now; request also gives
    choose_setup (one chose the setup of a request before)."""
    given = set(permissions)
    if "urgent" in given:
        given = (given - {"urgent"}) | {"process_now"}
    if "process" in given:
        given |= {"process_now", "choose_setup"}
    if "request" in given:
        given |= {"choose_setup"}
    return sorted(given, key=lambda p: list(PERMISSIONS).index(p) if p in PERMISSIONS else len(PERMISSIONS))


def level(permissions) -> str:
    """What the site calls may: order (and download, request), download (and view), or view."""
    given = effective(permissions)
    return "order" if "order" in given else "download" if "download" in given else "view"


def check_permissions(permissions) -> set:
    if not isinstance(permissions, list) or any(p not in PERMISSIONS for p in permissions):
        raise AccountError("permissions: " + ", ".join(PERMISSIONS))
    return set(permissions)

NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]{1,31}")         # kept as given; the same name in other capitals is the same account
SESSION_DAYS, INVITE_DAYS, MIN_PASSWORD, MAX_PASSWORD = 30, 7, 10, 200
SCRYPT = {"n": 2 ** 15, "r": 8, "p": 1, "maxmem": 64 * 1024 * 1024, "dklen": 32}
SCHEMA = """
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, role TEXT NOT NULL, password TEXT,
    enabled INTEGER NOT NULL DEFAULT 1, created REAL NOT NULL, last_login REAL);
CREATE TABLE IF NOT EXISTS invites (token TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id), expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id), created REAL NOT NULL, expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS orders (id INTEGER PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL,
    created REAL NOT NULL, items TEXT NOT NULL, kinds TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS requests (id INTEGER PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id), kind TEXT NOT NULL,
    data TEXT NOT NULL, created REAL NOT NULL, status TEXT NOT NULL DEFAULT 'new', note TEXT NOT NULL DEFAULT '', changed REAL);
CREATE TABLE IF NOT EXISTS runs_cleared (dataset TEXT PRIMARY KEY, upto REAL NOT NULL);
CREATE TABLE IF NOT EXISTS profiles (user INTEGER PRIMARY KEY REFERENCES users(id), profile TEXT NOT NULL DEFAULT '{}', settings TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS sets (id INTEGER PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '', everyone INTEGER NOT NULL DEFAULT 0, created REAL NOT NULL, changed REAL NOT NULL);
CREATE TABLE IF NOT EXISTS set_items (collection INTEGER NOT NULL REFERENCES sets(id), capture TEXT NOT NULL, PRIMARY KEY (collection, capture));
CREATE TABLE IF NOT EXISTS set_people (collection INTEGER NOT NULL REFERENCES sets(id), user INTEGER NOT NULL REFERENCES users(id), edit INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (collection, user));
CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id), time REAL NOT NULL, text TEXT NOT NULL,
    link TEXT NOT NULL DEFAULT '', read INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS account_requests (id INTEGER PRIMARY KEY, user INTEGER REFERENCES users(id), name TEXT NOT NULL, role TEXT NOT NULL,
    data TEXT NOT NULL, created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS download_keys (key TEXT PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id), expires REAL NOT NULL, captures TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS options (name TEXT PRIMARY KEY, value INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS datasets_shown (name TEXT PRIMARY KEY, shown INTEGER NOT NULL, changed REAL NOT NULL, by TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, time REAL NOT NULL, admin TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mails (id INTEGER PRIMARY KEY, time REAL NOT NULL, user INTEGER, address TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL,
    body TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'waiting', tries INTEGER NOT NULL DEFAULT 0, done REAL, error TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS tokens (token TEXT PRIMARY KEY, kind TEXT NOT NULL, user INTEGER, address TEXT NOT NULL DEFAULT '', expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS key_sessions (token TEXT PRIMARY KEY, key TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS api_keys (id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, user INTEGER NOT NULL REFERENCES users(id), label TEXT NOT NULL DEFAULT '',
    created REAL NOT NULL, by TEXT NOT NULL DEFAULT '', expires REAL, last_used REAL, last_address TEXT NOT NULL DEFAULT '', revoked REAL, revoked_by TEXT NOT NULL DEFAULT '');
"""
KINDS = ("processing", "target")
OPTIONS = {"account_requests": (1, 1), "scripts": (1, 1), "log_users": (1, 1), "log_user_days": (180, 3650), "log_admin_days": (0, 3650), "log_job_days": (0, 3650),
           "fetch_rate_1": (30, 600), "fetch_every_1": (0, 720), "fetch_rate_2": (30, 600), "fetch_every_2": (0, 720), "account_days": (365, 3650), "library_every": (24, 720),
           "checksum_gb": (80, 2000), "checksum_hour": (2, 23), "request_workers": (1, 4), "ancillary_reruns": (0, 20), "ancillary_hour": (1, 23),
           "api_keys": (1, 1), "api_key_days": (365, 3650)}   # the library's checksums: GB verified a night (0: none), the hour it starts   # places from the servers: requests a minute, hours between runs (0: by hand)    # default, largest; days: 0 keeps
# API keys (docs/API_KEYS.md): hyp_<id>_<secret>; only the secret's SHA-256 is kept. At most so many live keys per account; the
# days a key is still valid after a rotation; failed tries per address in 15 minutes before a pause; last_used written at most
# once a minute
API_PREFIX, API_KEYS_PER_ACCOUNT, API_OVERLAP_DAYS, API_FAILURES = "hyp", 20, 7, 30
API_KEY = re.compile(r"hyp_([0-9a-f]{12})_([A-Za-z0-9_-]{40,60})")
KEY_DAYS, KEYS = 7, 200                                                # a download key of a script: valid for days, at most per person
ASK_DAYS, ASK_OPEN, ASK_HOUR = 90, 100, 3      # from the first to the last step; kept for days; open at most; per address and hour
EXPIRY_WARN_DAYS = 14                                                  # the warning before an account expires
ORDER_LIMITS = {"order_max": (100, 5000), "order_wait": (0, 10080)}     # default, largest: captures in one order, minutes between two; 0 is no limit
COLUMNS = {"users": {"permissions": "TEXT", "approves": "TEXT NOT NULL DEFAULT ''", "publishes": "INTEGER NOT NULL DEFAULT 0", "starts": "INTEGER NOT NULL DEFAULT 0",
                     "order_max": "INTEGER", "order_wait": "INTEGER", "last_order": "REAL", "last_order_key": "TEXT NOT NULL DEFAULT ''", "last_seen": "REAL",
                     "email_login": "TEXT", "expires": "REAL", "expiry_warned": "REAL",
                     "api_only": "INTEGER NOT NULL DEFAULT 0"},     # api_only: made for API keys (no password, no e-mail); see docs/API_KEYS.md     # expires: the account stops (NULL: never)                                       # signs in with a link mailed to this address (no password)                  # added to databases made before
           "requests": {"decided_by": "TEXT NOT NULL DEFAULT ''", "unseen": "INTEGER NOT NULL DEFAULT 0", "edited_by": "TEXT NOT NULL DEFAULT ''", "edited": "REAL",
                        "direct": "INTEGER NOT NULL DEFAULT 0",
                        "hidden_own": "INTEGER NOT NULL DEFAULT 0", "hidden_staff": "INTEGER NOT NULL DEFAULT 0"},   # out of My requests / Processing requests          # processed directly by its person (permission process), not approved by another
           "audit": {"kind": "TEXT NOT NULL DEFAULT 'admin'"},
           "messages": {"kind": "TEXT NOT NULL DEFAULT ''", "sender": "TEXT NOT NULL DEFAULT ''"}}   # the Inbox's columns Kind and From
EMAIL = re.compile(r"[^@\s<>\"']{1,64}@[^@\s<>\"']{1,190}\.[A-Za-z]{2,24}")
# E-mail (sent by the worker, portal.common.mail): at most so many a day in all and an hour to one address; kept for days; tries
MAIL_DAY, MAIL_ADDRESS_HOUR, MAIL_KEEP_DAYS, MAIL_TRIES = 300, 5, 90, 5
MAIL_ADDRESS_DAYS = 30                      # after this the log of sent mail keeps only a masked address (a…@domain)


def masked(address: str) -> str:
    """a…@example.org: enough to recognize the domain in logs, not to write to it."""
    local, at, domain = (address or "").partition("@")
    return f"{local[:1]}…@{domain}" if at else ""
TOKEN_MINUTES = {"verify": 48 * 60, "reset": 120, "signin": 30}            # how long a mailed one-time link works
PROFILE = {"full_name": 100, "affiliation": 150, "position": 100, "contact_email": 254, "phone": 40, "website": 200, "about": 500}   # all optional
# what notices are about, for choosing which come by e-mail too (the Inbox has them all): (key, label, who may choose it)
MESSAGE_KINDS = {"request": "My request", "decide": "To decide", "failure": "Failed request", "account_ask": "Account wish",
                 "account": "My account", "place": "New captures", "share": "Shared dataset", "library": "Library check",
                 "down": "Portal status"}     # the Inbox's kinds


def message_kind(topic: str, link: str) -> str:
    """A message's kind, from its mail topic and its link (also for messages kept from before kinds were stored)."""
    if topic in ("decide", "failures", "accounts", "places", "shares", "library", "down"):
        return {"decide": "decide", "failures": "failure", "accounts": "account_ask", "places": "place", "shares": "share", "library": "library", "down": "down"}[topic]
    if link.startswith("#/admin/users"):
        return "account_ask"
    if link.startswith("#/account/answer"):
        return "decide"
    if link.startswith("#/account"):
        return "account"
    if link.startswith("#/sets/"):
        return "share"
    if link.startswith("#/captures"):
        return "place"
    return "request"


TOPICS = (("mine", "My requests and account", "all"), ("places", "New captures at my watched places", "all"),
          ("shares", "Datasets shared with me", "all"), ("decide", "Requests waiting for my decision", "approvers"),
          ("accounts", "Account requests", "admins"), ("failures", "Processing runs that failed", "admins"),
          ("library", "Damaged files in the library (checksums)", "admins"), ("down", "The portal is down or back (watchdog)", "admins"))
LINKS_IN_MAIL = 100                                           # captures linked in the mail at the end of a request
STATUSES = ("new", "accepted", "queued", "running", "done", "partial", "failed", "rejected")   # partial: some captures processed, others not
METHODS = ("ocsmart", "machi", "dps")                        # what the processing profiles can run
#: Fast corrections beside those of the standard setup that need no permission: a request with one of them is processed
#: with a setup of its own (the standard one's methods and it), as with the slow ones. SREM, for land (hypso-package
#: PR #150, Bilal et al. 2019; the user 2026-12-31)
EXTRA_METHODS = ("srem",)
#: Also in a processing setup or a profile (slow: not offered with the plain request)
SETUP_METHODS = ("polymer", "acolite", "toybox")
#: The slow or experimental corrections: each needs its own permission (ac_<method>); OC-SMART, MACHI and DPS need none
#: beyond request or process (TODO 171, the user 2026-12-19)
SLOW_METHODS = ("polymer", "acolite", "toybox")


def methods_for(permissions) -> tuple:
    """The corrections this person may process with."""
    given = effective(permissions)
    return METHODS + EXTRA_METHODS + tuple(m for m in SLOW_METHODS if f"ac_{m}" in given)


DAY, CAPTURE = re.compile(r"\d{4}-\d{2}-\d{2}"), re.compile(r"[A-Za-z0-9_.-]{3,120} HYPSO-[12]")      # as in a capture list: name satellite


def word_of(data: dict, key: str) -> str:
    return data[key].strip() if isinstance(data.get(key), str) else ""


class AccountError(Exception):
    """A refusal that the person may read."""


def digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"scrypt${SCRYPT['n']}${salt.hex()}${hashlib.scrypt(password.encode(), salt=salt, **SCRYPT).hex()}"


def check_password(password: str, stored: str | None) -> bool:
    """Takes as long for a user that does not exist."""
    _, n, salt, value = (stored or f"scrypt${SCRYPT['n']}${'00' * 16}${'00' * 32}").split("$")
    got = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), **{**SCRYPT, "n": int(n)})
    return hmac.compare_digest(got, bytes.fromhex(value)) and stored is not None


class Accounts:
    def __init__(self, path, clock=time.time):
        self.path, self.clock, self.lock, self.failures = Path(path).expanduser(), clock, threading.Lock(), {}
        self.asked: dict = {}
        self.tried: dict = {}                                    # asked for mailed links: per key, the times within the last hour
        self.signin_domains: tuple = ()                          # e-mail domains that may sign in with a mailed link (portal.serve --email-signin)
        self.signin_permissions = SIGNIN_PERMISSIONS
        try:
            self.site = mail.site_url()                          # the start of the links in mails; set by the server when not configured
        except mail.MailError:
            self.site = ""
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with self._db() as db:
            db.executescript(SCHEMA)
            db.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_name_nocase ON users (name COLLATE NOCASE)")   # AnnaK and annak: one account
            for table, columns in COLUMNS.items():
                have = {r["name"] for r in db.execute(f"PRAGMA table_info({table})")}
                for column, kind in columns.items():
                    if column not in have:
                        db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {kind}")
            if not db.execute("SELECT 1 FROM options WHERE name = 'expiry_seeded'").fetchone():     # once: accounts made before expiry start their time now
                days = (db.execute("SELECT value FROM options WHERE name = 'account_days'").fetchone() or [OPTIONS["account_days"][0]])[0]
                if days:
                    db.execute("UPDATE users SET expires = ? WHERE expires IS NULL AND role != 'admin' AND ' ' || coalesce(permissions, '') || ' ' NOT LIKE '% admin %'", (self.clock() + days * 86400,))
                db.execute("INSERT INTO options (name, value) VALUES ('expiry_seeded', 1)")
            for r in db.execute("SELECT id, role, approves, publishes, starts FROM users WHERE permissions IS NULL").fetchall():   # once: role and flags to permissions
                db.execute("UPDATE users SET permissions = ? WHERE id = ?", (" ".join(sorted(from_role(r["role"], r["approves"], r["publishes"], r["starts"]))), r["id"]))
            if not db.execute("SELECT 1 FROM options WHERE name = 'roles_two'").fetchone():          # once: everyone who could make datasets may feature captures
                db.execute("UPDATE users SET permissions = permissions || ' feature' WHERE ' ' || permissions || ' ' LIKE '% datasets %' AND ' ' || permissions || ' ' NOT LIKE '% feature %'")
                db.execute("INSERT INTO options (name, value) VALUES ('roles_two', 1)")
            if not db.execute("SELECT 1 FROM options WHERE name = 'perm_split'").fetchone():         # once (2026-12-07): nobody loses what they could do
                for r in db.execute("SELECT id, permissions FROM users WHERE permissions IS NOT NULL").fetchall():
                    db.execute("UPDATE users SET permissions = ? WHERE id = ?", (" ".join(split_permissions(r["permissions"].split())), r["id"]))
                db.execute("INSERT INTO options (name, value) VALUES ('perm_split', 1)")
            if not db.execute("SELECT 1 FROM options WHERE name = 'ac_perms'").fetchone():          # once (2026-12-19): who chose setups could run POLYMER and ACOLITE
                for r in db.execute("SELECT id, permissions FROM users WHERE ' ' || coalesce(permissions, '') || ' ' LIKE '% choose_setup %'").fetchall():
                    db.execute("UPDATE users SET permissions = ? WHERE id = ?", (" ".join(sorted(set(r["permissions"].split()) | {"ac_polymer", "ac_acolite"})), r["id"]))
                db.execute("INSERT INTO options (name, value) VALUES ('ac_perms', 1)")
            db.execute("UPDATE users SET role = CASE WHEN ' ' || coalesce(permissions, '') || ' ' LIKE '% admin %' THEN 'admin' ELSE 'user' END WHERE role NOT IN ('user', 'admin') "
                       "OR role != CASE WHEN ' ' || coalesce(permissions, '') || ' ' LIKE '% admin %' THEN 'admin' ELSE 'user' END")   # viewer, downloader, member, custom: user
        os.chmod(self.path, 0o600)

    def _db(self):
        db = sqlite3.connect(self.path, timeout=20, factory=_Closing)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        return db

    # ---- management
    def invite(self, name: str, permissions=NEW_PERMISSIONS) -> str:
        """A new account with these permissions (a list, or a space-separated text; "admin" for an admin), or a new password
        for an existing one, which keeps its own: the one-time token. Ends the account's sessions."""
        name = self.canon(name)                                  # an existing account keeps its capitals
        if not NAME.fullmatch(name):
            raise AccountError("names: 2 to 32 of A-Z a-z 0-9 . _ -, starting with a letter or digit")
        given = set(permission_list(permissions))
        role = role_of(given)
        token = secrets.token_urlsafe(32)
        with self._db() as db:
            db.execute("INSERT OR IGNORE INTO users (name, role, permissions, created, expires) VALUES (?, ?, ?, ?, ?)", (name, role, " ".join(sorted(given, key=list(PERMISSIONS).index)), self.clock(), self._lifetime(db, role)))
            user = db.execute("SELECT id FROM users WHERE name = ? COLLATE NOCASE", (name,)).fetchone()["id"]
            db.execute("DELETE FROM invites WHERE user = ?", (user,))
            db.execute("DELETE FROM sessions WHERE user = ?", (user,))
            db.execute("INSERT INTO invites VALUES (?, ?, ?)", (digest(token), user, self.clock() + INVITE_DAYS * 86400))
        return token

    def canon(self, name: str) -> str:
        """The account's name as kept (its capitals), for a name in any capitals; else the name as given."""
        name = name.strip() if isinstance(name, str) else ""
        with self._db() as db:
            row = db.execute("SELECT name FROM users WHERE name = ? COLLATE NOCASE", (name,)).fetchone()
        return row["name"] if row else name

    def _lifetime(self, db, role: str) -> float | None:
        """When a new account expires: after the set days, never for an admin's (nor when the days are 0)."""
        days = (db.execute("SELECT value FROM options WHERE name = 'account_days'").fetchone() or [OPTIONS["account_days"][0]])[0]
        return None if role == "admin" or not days else self.clock() + days * 86400

    def users(self) -> list[dict]:
        with self._db() as db:
            rows = [dict(r) for r in db.execute("SELECT u.name, u.role, u.permissions, u.enabled, u.approves, u.publishes, u.starts, u.order_max, u.order_wait, u.password IS NOT NULL AS joined, u.last_login, u.last_seen, u.created, "
                    "u.last_order, u.expires, p.profile, p.settings, (SELECT count(*) FROM orders WHERE user = u.id) AS orders, (SELECT count(*) FROM requests WHERE user = u.id) AS requests, (SELECT count(*) FROM sets WHERE owner = u.id) AS sets, "
                    "(SELECT count(*) FROM sessions WHERE user = u.id AND expires > ?) AS sessions, u.api_only, "
                    "(SELECT count(*) FROM api_keys WHERE user = u.id AND revoked IS NULL AND (expires IS NULL OR expires > ?)) AS keys FROM users u LEFT JOIN profiles p ON p.user = u.id ORDER BY u.name", (self.clock(), self.clock()))]
        for r in rows:
            r["permissions"] = sorted((r["permissions"] or "").split(), key=list(PERMISSIONS).index)
            profile, settings = json.loads(r.pop("profile") or "{}"), json.loads(r.pop("settings") or "{}")
            r |= {"email": settings.get("email", ""), "email_verified": bool(settings.get("email_verified")), "profile": profile}
            r |= {"full_name": profile.get("full_name", ""), "affiliation": profile.get("affiliation", ""), "contact_email": profile.get("contact_email", "")}
        return rows

    def permissions(self, name: str) -> set:
        with self._db() as db:
            row = db.execute("SELECT permissions FROM users WHERE name = ? COLLATE NOCASE", (name.strip(),)).fetchone()
        if row is None:
            raise AccountError(f"no account {name}")
        return set((row["permissions"] or "").split())

    def set_permissions(self, name: str, permissions) -> None:
        """The account's permissions; its role, approves, publishes and starts follow."""
        given = check_permissions(sorted(permissions))
        with self._db() as db:
            if not db.execute("UPDATE users SET permissions = ?, role = ?, approves = ?, publishes = ?, starts = ? WHERE name = ? COLLATE NOCASE",
                              (" ".join(sorted(given, key=list(PERMISSIONS).index)), role_of(given), " ".join(k for k in KINDS if f"approve_{k}" in given),
                               int("publish" in given), int("start_processing" in given), name.strip())).rowcount:
                raise AccountError(f"no account {name}")

    def set_approver(self, name: str, kinds) -> None:
        if not isinstance(kinds, list) or any(k not in KINDS for k in kinds):
            raise AccountError("approver of: " + ", ".join(KINDS))
        self.set_permissions(name, {p for p in self.permissions(name) if not p.startswith("approve_")} | {f"approve_{k}" for k in kinds})

    def change(self, name: str, **what) -> None:
        """enabled: 0 or 1 (what an account may do: set_permissions)."""
        for key in what:
            if key != "enabled":
                raise AccountError(f"cannot set {key}")
        with self._db() as db:
            if "enabled" in what and not db.execute("UPDATE users SET enabled = ? WHERE name = ? COLLATE NOCASE", (what["enabled"], name.strip())).rowcount:
                raise AccountError(f"no account {name}")
            if what.get("enabled") == 0:
                db.execute("DELETE FROM sessions WHERE user = (SELECT id FROM users WHERE name = ? COLLATE NOCASE)", (name.strip(),))

    def remove(self, name: str) -> None:
        """The account and all of its data."""
        with self._db() as db:
            row = db.execute("SELECT id, name FROM users WHERE name = ? COLLATE NOCASE", (name.strip(),)).fetchone()
            if row is None:
                raise AccountError(f"no account {name}")
            for (mine,) in db.execute("SELECT id FROM sets WHERE owner = ?", (row["id"],)).fetchall():
                self._drop_set(db, mine)
            db.execute("DELETE FROM set_people WHERE user = ?", (row["id"],))
            tables = {r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
            for table in ("sessions", "invites", "orders", "requests", "messages", "profiles", "account_requests", "download_keys", "api_keys", "own_places", "usage_limits", "ratings", "tokens", "mails"):
                if table in tables:
                    db.execute(f"DELETE FROM {table} WHERE user = ?", (row["id"],))
            db.execute("DELETE FROM audit WHERE admin = ? AND kind = 'user'", (row["name"],))
            db.execute("DELETE FROM users WHERE id = ?", (row["id"],))

    def admins(self) -> int:
        """Admins that can sign in."""
        with self._db() as db:
            return db.execute("SELECT count(*) FROM users WHERE role = 'admin' AND enabled = 1 AND password IS NOT NULL").fetchone()[0]

    def note(self, admin: str, action: str, detail: str = "") -> None:
        with self._db() as db:
            db.execute("INSERT INTO audit (time, admin, action, detail) VALUES (?, ?, ?, ?)", (self.clock(), admin, action, detail[:300]))

    def act(self, name: str, action: str, detail: str = "") -> None:
        """What somebody did, if that is recorded. Deleted after the days that admins have set, and with the account."""
        if not self.option("log_users"):
            return
        with self._db() as db:
            db.execute("INSERT INTO audit (time, admin, action, detail, kind) VALUES (?, ?, ?, ?, 'user')", (self.clock(), name, action, detail[:300]))
            db.execute("DELETE FROM audit WHERE kind = 'user' AND id <= (SELECT max(id) FROM audit) - 50000")      # a flood of attempts does not fill the disk
        self.purge()

    def purge(self) -> None:
        """Delete what is older than set."""
        with self._db() as db:
            for kind in ("user", "admin"):
                days = self.option(f"log_{kind}_days")
                if days:
                    db.execute("DELETE FROM audit WHERE kind = ? AND time < ?", (kind, self.clock() - days * 86400))
            db.execute("DELETE FROM download_keys WHERE expires < ?", (self.clock(),))
            db.execute("DELETE FROM tokens WHERE expires < ?", (self.clock(),))
            db.execute("DELETE FROM mails WHERE time < ? AND state != 'waiting'", (self.clock() - MAIL_KEEP_DAYS * 86400,))
            old = self.clock() - MAIL_ADDRESS_DAYS * 86400                  # older log entries: the address masked
            for r in db.execute("SELECT id, address FROM mails WHERE time < ? AND state != 'waiting' AND address NOT LIKE '%…@%'", (old,)).fetchall():
                db.execute("UPDATE mails SET address = ? WHERE id = ?", (masked(r["address"]), r["id"]))

    def prune(self, kind: str, days: int) -> int:
        """Delete now what people ("user") or admins ("admin") did more than so many days ago; how many."""
        if kind not in ("user", "admin") or not isinstance(days, int) or isinstance(days, bool) or not 1 <= days <= 3650:
            raise AccountError("days from 1 to 3650")
        with self._db() as db:
            return db.execute("DELETE FROM audit WHERE kind = ? AND time < ?", (kind, self.clock() - days * 86400)).rowcount

    def audit(self, n: int = 50) -> list[dict]:
        with self._db() as db:
            return [dict(r) for r in db.execute("SELECT time, admin, action, detail, kind FROM audit ORDER BY id DESC LIMIT ?", (n,))]

    def runs_cleared(self) -> dict:
        with self._db() as db:
            return {r["dataset"]: r["upto"] for r in db.execute("SELECT dataset, upto FROM runs_cleared")}

    def options(self) -> dict:
        with self._db() as db:
            kept = {r["name"]: r["value"] for r in db.execute("SELECT name, value FROM options")}
        return {k: kept.get(k, v[0]) for k, v in OPTIONS.items()}

    def option(self, name: str) -> int:
        return self.options()[name]

    def default_setup(self) -> str:
        """The processing setup (profile) of who may not choose one (without the permission choose_setup): standard at first."""
        with self._db() as db:
            row = db.execute("SELECT value FROM options WHERE name = 'default_setup'").fetchone()
        return str(row["value"]) if row and row["value"] else "standard"

    def set_default_setup(self, name: str) -> None:
        if not isinstance(name, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", name):
            raise AccountError("a setup's name")
        with self._db() as db:
            db.execute("INSERT INTO options (name, value) VALUES ('default_setup', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value", (name,))

    # ---- datasets of the catalog: shown to everyone, or to admins only until an admin shows them
    def datasets_shown(self, catalog) -> dict:
        """{name: shown} for the catalog's datasets ({name: visibility of the catalog}, or names). The first time, the
        datasets there are shown (nothing visible disappears), except those the catalog marks ``admins``; a dataset the
        catalog gets later is shown to admins only until an admin shows it."""
        marks = catalog if isinstance(catalog, dict) else {n: "" for n in catalog}
        names = sorted(marks)
        with self._db() as db:
            seeded = db.execute("SELECT value FROM options WHERE name = 'datasets_seeded'").fetchone()
            if not seeded:
                db.executemany("INSERT OR IGNORE INTO datasets_shown (name, shown, changed, by) VALUES (?, ?, ?, 'existing')",
                               [(n, int(marks[n] != "admins"), self.clock()) for n in names])
                db.execute("INSERT INTO options (name, value) VALUES ('datasets_seeded', 1)")
            kept = {r["name"]: bool(r["shown"]) for r in db.execute("SELECT name, shown FROM datasets_shown")}
        return {n: kept.get(n, False) for n in names}

    def hidden_datasets(self, user, catalog_names) -> set:
        """The datasets this person does not see: none for an admin."""
        if user and user.get("role") == "admin":
            return set()
        return {n for n, shown in self.datasets_shown(catalog_names).items() if not shown}

    # ---- downloads by a script: its key stands for the person, for the captures it was made for, for some days
    def download_key(self, user: dict, captures: list[str]) -> str:
        if not self.option("scripts"):
            raise AccountError("downloads by script are switched off")
        if "download" not in user["permissions"]:
            raise AccountError("your account cannot download")
        key = secrets.token_urlsafe(32)
        with self._db() as db:
            db.execute("DELETE FROM download_keys WHERE expires < ?", (self.clock(),))
            db.execute("INSERT INTO download_keys VALUES (?, ?, ?, ?)", (digest(key), user["id"], self.clock() + KEY_DAYS * 86400, json.dumps(sorted(set(captures)))))
            db.execute("DELETE FROM download_keys WHERE user = ? AND key NOT IN (SELECT key FROM download_keys WHERE user = ? ORDER BY expires DESC LIMIT ?)", (user["id"], user["id"], KEYS))
        return key

    def person(self, name: str) -> dict | None:
        """An account by name, as user() gives it (for limits of someone who is not signed in), else None."""
        with self._db() as db:
            row = db.execute("SELECT id, name, role, permissions FROM users WHERE name = ? COLLATE NOCASE", (name,)).fetchone()
        if row is None:
            return None
        given = set((row["permissions"] or "").split())
        return {"id": row["id"], "name": row["name"], "role": "admin" if "admin" in given else row["role"], "permissions": sorted(effective(given))}

    def key_owner(self, key: str | None, capture: str) -> dict | None:
        """The person whose script key opens this capture (for metering), else None."""
        if not self.key_opens(key, capture):
            return None
        with self._db() as db:
            row = db.execute("SELECT u.id, u.name, u.role, u.permissions FROM download_keys k JOIN users u ON u.id = k.user WHERE k.key = ?", (digest(key),)).fetchone()
        return row and {"id": row["id"], "name": row["name"], "role": "admin" if "admin" in (row["permissions"] or "").split() else row["role"],
                        "permissions": sorted(effective((row["permissions"] or "").split()))}

    def key_opens(self, key: str | None, capture: str) -> bool:
        if not key or len(key) > 100 or not self.option("scripts"):
            return False
        with self._db() as db:
            row = db.execute("SELECT k.captures, u.permissions FROM download_keys k JOIN users u ON u.id = k.user WHERE k.key = ? AND k.expires > ? AND u.enabled = 1", (digest(key), self.clock())).fetchone()
        return bool(row) and "download" in effective((row["permissions"] or "").split()) and capture in json.loads(row["captures"])

    def clear_runs(self, who: dict, data: dict) -> None:
        """Dataset runs out of the list until a new run (the files stay); restore: all shown again. Admins and who manages
        the queue (the Processing queue page)."""
        runs = data.get("runs") if isinstance(data.get("runs"), dict) else {}
        with self._db() as db:
            if data.get("restore"):
                db.execute("DELETE FROM runs_cleared")
            for dataset, upto in runs.items():
                if not (isinstance(dataset, str) and re.fullmatch(r"[\w.-]{1,100}", dataset) and isinstance(upto, (int, float))):
                    raise AccountError("runs: {dataset: time}")
                db.execute("INSERT INTO runs_cleared VALUES (?, ?) ON CONFLICT (dataset) DO UPDATE SET upto = excluded.upto", (dataset, float(upto)))
        self.note(who["name"], "clear dataset runs", "all shown again" if data.get("restore") else ", ".join(sorted(runs)))

    def manage(self, admin: dict, action: str, data: dict) -> dict:
        """What the admin page does to accounts and requests. An admin cannot lock themself or the last admin out."""
        if admin["role"] != "admin":
            raise AccountError("only admins may do this")
        name = self.canon(data["name"]) if isinstance(data.get("name"), str) else ""
        known = {u["name"]: u for u in self.users()}
        out: dict = {"ok": True}
        if action in ("reset", "permissions", "enabled", "remove", "approver", "publisher", "starter", "user_limits", "user_info", "expiry") and name not in known:
            raise AccountError("no such account")
        if action in ("permissions", "enabled", "remove", "reset") and name == admin["name"] and not (action == "enabled" and data.get("enabled") == 1):
            raise AccountError("not for your own account here (use your account page)")
        if action == "mail_test":                                      # Management, Status: one test mail, sent by the worker in a few seconds
            with self._db() as db:
                address = (data.get("email") or "").strip() if isinstance(data.get("email"), str) else ""
                address = address or self._settings(db, admin["id"]).get("email", "")
                if not EMAIL.fullmatch(address or ""):
                    raise AccountError("give an e-mail address (or set your own under Account, Settings)")
                if not self._mail(db, address, "test", "HYPSO Data Portal: test", self._letter(
                        f"This is a test message from the HYPSO Data Portal, sent by {admin['name']} from Administration. Mail works."), admin["id"]):
                    raise AccountError("not sent: over the mail limits (300 a day, 5 an hour to one address)")
            self.note(admin["name"], "test mail", masked(address))
            out["mailed"] = address
            return out
        if action == "runs_clear":
            self.clear_runs(admin, data)
            return out
        if action in ("key_add", "key_account", "key_revoke", "key_rotate"):     # API keys (Administration, API keys); audited in the methods
            days = data.get("days")
            if days is not None and (isinstance(days, bool) or not isinstance(days, int)):
                raise AccountError("days: a whole number (0: never expires)")
            label = word_of(data, "label")
            if action == "key_add":
                if name not in known:
                    raise AccountError("no such account")
                key, info = self.make_key(name, label, days, by=admin["name"])
            elif action == "key_account":
                key, info = self.key_account(word_of(data, "name"), data.get("permissions", list(NEW_PERMISSIONS)), label, days, by=admin["name"])
            elif action == "key_rotate":
                key, info = self.rotate_key(word_of(data, "id"), by=admin["name"])
            else:
                self.revoke_key(word_of(data, "id"), by=admin["name"])
                return out
            return out | {"key": key, "info": info}
        if action == "dataset_shown":
            dataset = data.get("dataset")
            if not isinstance(dataset, str) or not dataset or len(dataset) > 100 or not isinstance(data.get("shown"), bool):
                raise AccountError("a dataset and shown: true or false")
            with self._db() as db:
                db.execute("INSERT INTO datasets_shown (name, shown, changed, by) VALUES (?, ?, ?, ?) ON CONFLICT (name) DO UPDATE SET "
                           "shown = excluded.shown, changed = excluded.changed, by = excluded.by", (dataset, int(data["shown"]), self.clock(), admin["name"]))
            self.note(admin["name"], "show dataset" if data["shown"] else "hide dataset", dataset)
            return out
        if action in ("invite", "reset"):
            email = data.get("email").strip() if isinstance(data.get("email"), str) else ""
            if email and not EMAIL.fullmatch(email):
                raise AccountError("not an e-mail address")
        if action == "invite":
            if name in known:
                raise AccountError("this account exists: use Reset")
            given = permission_list(data.get("permissions", list(NEW_PERMISSIONS)))
            if not email and "admin" not in given:
                raise AccountError("give the e-mail address: every account except an admin's is linked to one")
            out["token"] = self.invite(name, given)
            data = {**data, "role": " ".join(given)}                                                     # for the audit line
            if email:
                out["mailed"] = self._mail_link(name, out["token"], email, new=True)
        elif action == "reset":
            out["token"] = self.invite(name)   # an existing account keeps its permissions
            out["mailed"] = self._mail_link(name, out["token"], email, new=False)                               # to the address given, else the account's own
        elif action == "expiry":                                       # when the account stops: a time (UTC seconds), or None for never
            ends = data.get("expires")
            if ends is not None and (isinstance(ends, bool) or not isinstance(ends, (int, float))):
                raise AccountError("expires: a time, or none for never")
            if name == admin["name"] and ends is not None and ends <= self.clock():
                raise AccountError("not your own account into the past")
            with self._db() as db:
                db.execute("UPDATE users SET expires = ?, expiry_warned = NULL WHERE name = ? COLLATE NOCASE", (ends, name))
                if ends is not None and ends <= self.clock():
                    db.execute("DELETE FROM sessions WHERE user = (SELECT id FROM users WHERE name = ? COLLATE NOCASE)", (name,))
            name = f"{name}: {time.strftime('%Y-%m-%d', time.gmtime(ends)) if ends else 'never'}"
        elif action == "force_reset":                                  # passwords cleared: one account, a role, or all (not the admin's own)
            out |= self._force_reset(admin, data)
            name = f"{out['scope']}: {len(out['reset'])} reset, {len(out['mailed'])} mailed"
        elif action == "user_info":                                    # Management, Accounts: an admin corrects someone's details
            with self._db() as db:
                target = {"id": db.execute("SELECT id FROM users WHERE name = ? COLLATE NOCASE", (name,)).fetchone()["id"], "name": name,
                          "role": "admin" if known[name]["role"] == "admin" or "admin" in known[name]["permissions"] else known[name]["role"]}
            if isinstance(data.get("profile"), dict):
                self.set_profile(target, data["profile"])
            if isinstance(data.get("email"), str):
                out["sent"] = self._set_address(target, data["email"], by=admin["name"])
        elif action == "enabled":
            self.change(name, enabled=1 if data.get("enabled") else 0)
        elif action == "approver":
            self.set_approver(name, data.get("kinds"))
        elif action == "permissions":
            given = check_permissions(data.get("permissions"))
            if "admin" not in given and "admin" in known[name]["permissions"] and not known[name].get("email"):
                raise AccountError(f"{name} has no e-mail address, which every account except an admin's needs: give one first")
            self.set_permissions(name, given)
            data = {**data, "role": " ".join(sorted(data["permissions"], key=list(PERMISSIONS).index))}      # for the audit line
        elif action in ("publisher", "starter"):
            flag = "publish" if action == "publisher" else "start_processing"
            self.set_permissions(name, (self.permissions(name) | {flag}) if data.get("on") else (self.permissions(name) - {flag}))
        elif action == "options":
            values = {k: int(v) if isinstance(v, (bool, int)) else -1 for k, v in data.items() if k in OPTIONS}
            if not values or any(not 0 <= v <= OPTIONS[k][1] for k, v in values.items()):
                raise AccountError("settings are switches or numbers from 0 to " + ", ".join(sorted({str(OPTIONS[k][1]) for k in values})))
            with self._db() as db:
                db.executemany("INSERT INTO options (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", values.items())
            name = ", ".join(f"{k} {v}" for k, v in values.items())
            self.purge()
        elif action == "account_answer":
            out |= self._answer_account(admin, data)
            name = out.pop("who")
        elif action == "limits":
            values = {k: self._limit(k, data.get(k)) for k in ORDER_LIMITS}
            if None in values.values():
                raise AccountError("give both limits; 0 is no limit")
            with self._db() as db:
                db.executemany("INSERT INTO options (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", values.items())
            name = ", ".join(f"{k} {v}" for k, v in values.items())
        elif action == "user_limits":
            values = {k: self._limit(k, data.get(k)) for k in ORDER_LIMITS}
            with self._db() as db:
                db.execute("UPDATE users SET order_max = ?, order_wait = ? WHERE name = ? COLLATE NOCASE", (values["order_max"], values["order_wait"], name))
        elif action == "remove":
            self.remove(name)
        elif action == "decide":
            note = data["note"] if isinstance(data.get("note"), str) else ""
            if not isinstance(data.get("id"), int) or isinstance(data.get("id"), bool) or len(note) > 500:
                raise AccountError("no such request")
            self.set_request(data["id"], data.get("status"), note.strip(), admin["name"])
            name = f"{data['id']} {data.get('status')}"
        else:
            raise AccountError("no such action")
        self.note(admin["name"], action, f"{name} {data.get('role') or ''} {' '.join(data['kinds']) if action == 'approver' else ''}".strip())
        return out

    # ---- API keys (docs/API_KEYS.md): a key stands for its account, with that account's permissions and quotas
    def _key_days(self, db, days) -> float | None:
        """When a new key ends: after the days given, else the set default (option api_key_days); 0: never."""
        if days is None:
            days = (db.execute("SELECT value FROM options WHERE name = 'api_key_days'").fetchone() or [OPTIONS["api_key_days"][0]])[0]
        if not 0 <= days <= OPTIONS["api_key_days"][1]:
            raise AccountError(f"days: 0 (never) to {OPTIONS['api_key_days'][1]}")
        return self.clock() + days * 86400 if days else None

    def _new_key(self, db, user: int, label: str, expires: float | None, by: str) -> tuple[str, str]:
        if len(label) > 100:
            raise AccountError("a label of at most 100 characters")
        live = db.execute("SELECT count(*) FROM api_keys WHERE user = ? AND revoked IS NULL AND (expires IS NULL OR expires > ?)", (user, self.clock())).fetchone()[0]
        if live >= API_KEYS_PER_ACCOUNT:
            raise AccountError(f"this account has {API_KEYS_PER_ACCOUNT} valid keys already: revoke one first")
        key_id, secret = secrets.token_hex(6), secrets.token_urlsafe(32)
        db.execute("INSERT INTO api_keys (id, hash, user, label, created, by, expires) VALUES (?, ?, ?, ?, ?, ?, ?)",
                   (key_id, digest(secret), user, label, self.clock(), by, expires))
        return f"{API_PREFIX}_{key_id}_{secret}", key_id

    def make_key(self, name: str, label: str = "", days: int | None = None, by: str = "") -> tuple[str, dict]:
        """A new key of an existing account: the key itself (shown once, never kept) and what is kept of it."""
        with self._db() as db:
            row = db.execute("SELECT id, name FROM users WHERE name = ? COLLATE NOCASE", (name.strip(),)).fetchone()
            if row is None:
                raise AccountError(f"no account {name}")
            key, key_id = self._new_key(db, row["id"], label.strip(), self._key_days(db, days), by)
        self.note(by or "(server)", "key_add", f"{row['name']} {key_id} {label.strip()}".strip())
        return key, self.api_key(key_id)

    def key_account(self, name: str, permissions, label: str = "", days: int | None = None, by: str = "") -> tuple[str, dict]:
        """A new account that has only API keys (no password, no e-mail address), and its first key. Its expiry is the
        set account days, as for invited accounts; an e-mail address and a password can be added later (docs/API_KEYS.md)."""
        name = (name or "").strip()
        if not NAME.fullmatch(name):
            raise AccountError("names: 2 to 32 of A-Z a-z 0-9 . _ -, starting with a letter or digit")
        given = permission_list(permissions)
        if "admin" in given:
            raise AccountError("an admin account needs a password: invite it instead")
        with self._db() as db:
            if db.execute("SELECT 1 FROM users WHERE name = ? COLLATE NOCASE", (name,)).fetchone():
                raise AccountError("this account exists: give it a key instead")
            db.execute("INSERT INTO users (name, role, permissions, created, expires, api_only) VALUES (?, 'user', ?, ?, ?, 1)",
                       (name, " ".join(given), self.clock(), self._lifetime(db, "user")))
            user = db.execute("SELECT id FROM users WHERE name = ?", (name,)).fetchone()["id"]
            key, key_id = self._new_key(db, user, label.strip(), self._key_days(db, days), by)
        self.note(by or "(server)", "key_account", f"{name} {' '.join(given)} {key_id}")
        return key, self.api_key(key_id)

    def api_keys(self, name: str | None = None) -> list[dict]:
        """The keys (never their secrets), newest first; of one account, or all. state: valid, expired, revoked."""
        with self._db() as db:
            rows = db.execute("SELECT k.id, u.name AS user, k.label, k.created, k.by, k.expires, k.last_used, k.last_address, k.revoked, k.revoked_by, u.api_only "
                              "FROM api_keys k JOIN users u ON u.id = k.user" + (" WHERE u.name = ? COLLATE NOCASE" if name else "") + " ORDER BY k.created DESC, k.rowid DESC",
                              (name,) if name else ()).fetchall()
        now = self.clock()
        return [dict(r) | {"api_only": bool(r["api_only"]), "state": "revoked" if r["revoked"] else "expired" if r["expires"] is not None and r["expires"] <= now else "valid"} for r in rows]

    def api_key(self, key_id: str) -> dict:
        found = [k for k in self.api_keys() if k["id"] == key_id]
        if not found:
            raise AccountError("no such key")
        return found[0]

    def revoke_key(self, key_id: str, by: str = "") -> None:
        """The key stops at once (kept in the list, revoked); sessions it opened on the website end too."""
        key = self.api_key(key_id)
        with self._db() as db:
            db.execute("UPDATE api_keys SET revoked = ?, revoked_by = ? WHERE id = ? AND revoked IS NULL", (self.clock(), by, key_id))
            db.execute("DELETE FROM sessions WHERE token IN (SELECT token FROM key_sessions WHERE key = ?)", (key_id,))
        self.note(by or "(server)", "key_revoke", f"{key['user']} {key_id}")

    def rotate_key(self, key_id: str, by: str = "", overlap_days: int = API_OVERLAP_DAYS) -> tuple[str, dict]:
        """A new key for the same account, label and length of validity; the old one still works for overlap_days (to
        change the scripts), then ends."""
        old = self.api_key(key_id)
        if old["state"] != "valid":
            raise AccountError(f"this key is {old['state']}: give the account a new one instead")
        with self._db() as db:
            user = db.execute("SELECT user FROM api_keys WHERE id = ?", (key_id,)).fetchone()["user"]
            span = old["expires"] - old["created"] if old["expires"] else None
            key, new_id = self._new_key(db, user, old["label"], self.clock() + span if span else None, by)
            ends = self.clock() + overlap_days * 86400
            db.execute("UPDATE api_keys SET expires = ? WHERE id = ? AND (expires IS NULL OR expires > ?)", (ends, key_id, ends))
        self.note(by or "(server)", "key_rotate", f"{old['user']} {key_id} -> {new_id}, old valid {overlap_days} days")
        return key, self.api_key(new_id)

    def _key_tries(self, address: str, failed: bool | None = None) -> bool:
        """Failed keys per address: True when there were too many in the last 15 minutes. failed=True counts one more,
        False forgets them (a good key)."""
        k, now = f"k:{address}", self.clock()
        with self.lock:
            tries = [t for t in self.failures.get(k, []) if now - t < 900]
            if failed:
                tries.append(now)
            if tries and failed is not False:
                self.failures[k] = tries
            else:
                self.failures.pop(k, None)
        return len(tries) > API_FAILURES

    def api_user(self, key: str | None, address: str = "") -> dict | None:
        """The account a key stands for (as user() gives it, with the key's id), or None for a key that is not valid.
        AccountError when this address tried too many wrong keys."""
        if not key or not self.option("api_keys"):
            return None
        if self._key_tries(address):
            raise AccountError("too many wrong keys; try again in 15 minutes")
        m = API_KEY.fullmatch(key.strip())
        now = self.clock()
        with self._db() as db:
            row = m and db.execute("SELECT u.id, u.name, u.role, u.permissions, u.api_only, k.hash, k.last_used FROM api_keys k JOIN users u ON u.id = k.user "
                                   "WHERE k.id = ? AND k.revoked IS NULL AND (k.expires IS NULL OR k.expires > ?) AND u.enabled = 1 AND (u.expires IS NULL OR u.expires > ?)",
                                   (m.group(1), now, now)).fetchone()
            if not row or not hmac.compare_digest(row["hash"], digest(m.group(2))):
                self._key_tries(address, True)
                return None
            if (row["last_used"] or 0) < now - 60:
                db.execute("UPDATE api_keys SET last_used = ?, last_address = ? WHERE id = ?", (now, address[:64], m.group(1)))
                db.execute("UPDATE users SET last_seen = ? WHERE id = ?", (now, row["id"]))
        self._key_tries(address, False)
        return self._who(row) | {"key": m.group(1)}

    def key_login(self, key: str, address: str = "") -> str:
        """Website sign-in with an API key: a session like a password's, which ends when the key is revoked."""
        user = self.api_user(key, address)
        if user is None:
            raise AccountError("this key is not valid (wrong, expired, revoked, or API keys are switched off)")
        with self._db() as db:
            token = self._session(db, user["id"])
            db.execute("INSERT INTO key_sessions VALUES (?, ?)", (digest(token), user["key"]))
        self.act(user["name"], "sign in with an API key", user["key"])
        return token

    # ---- a message shown to everyone at the top of every page (e.g. where the server runs now), set by admins; a file
    # beside the database, so that it lives with this installation and not in the code
    BANNER_MAX = 500

    def banner(self) -> str:
        path = self.path.parent / "banner.txt"
        try:
            stamp = path.stat().st_mtime_ns
        except OSError:
            return ""
        if getattr(self, "_banner", (None, ""))[0] != stamp:
            self._banner = (stamp, path.read_text(errors="replace").strip()[:self.BANNER_MAX])
        return self._banner[1]

    def set_banner(self, text: str) -> str:
        text = " ".join(str(text or "").split())
        if len(text) > self.BANNER_MAX:
            raise AccountError(f"at most {self.BANNER_MAX} characters")
        path = self.path.parent / "banner.txt"
        if text:
            tmp = path.with_suffix(".tmp")
            tmp.write_text(text + "\n")
            tmp.chmod(0o644)
            tmp.replace(path)
        else:
            path.unlink(missing_ok=True)
        return text

    # ---- asking for an account (anybody), or for more permissions (signed in); admins answer
    def asking(self) -> bool:
        return bool(self.option("account_requests"))

    def ask_account(self, user: dict | None, data: dict, address: str = "") -> None:
        if not self.asking():
            raise AccountError("accounts cannot be asked for here")
        text = lambda k, n: data[k].strip() if isinstance(data.get(k), str) and len(data[k]) <= n else ""  # noqa: E731
        reason = text("reason", 1000)
        wanted = data.get("permissions") or ["view"]
        if not isinstance(wanted, list) or any(p not in ASKABLE for p in wanted):
            raise AccountError("permissions that can be asked for: " + ", ".join(ASKABLE))
        wanted = [p for p in permission_list(wanted) if not user or p not in user["permissions"]]
        if user is not None and not wanted:
            raise AccountError("your account may do that already")
        role = " ".join(wanted)                                                # kept in the column role: the permissions asked for
        if not reason:
            raise AccountError("please say what you want to do with it (at most 1000 characters)")
        if user is None:
            if data.get("website"):                                      # a field that people do not see: filled in by programs
                return
            name, clean = text("name", 32), {k: text(k, PROFILE[k]) for k in ("full_name", "affiliation", "contact_email")}
            if not NAME.fullmatch(name):
                raise AccountError("name: 2 to 32 of A-Z a-z 0-9 . _ -, starting with a letter or digit")
            if not clean["full_name"] or not EMAIL.fullmatch(clean["contact_email"]):
                raise AccountError("please give your full name and an e-mail address, so that an admin can answer")
            now = self.clock()
            with self.lock:                                              # in memory only
                self.asked = {k: t for k, t in ((k, [x for x in t if now - x < 3600]) for k, t in self.asked.items()) if t}
                if len(self.asked.get(address, [])) >= (ASK_HOUR if address else 10 * ASK_HOUR):
                    raise AccountError("too many requests; please try again in an hour")
                self.asked.setdefault(address, []).append(now)
        else:
            name, clean = user["name"], {}
        with self._db() as db:
            db.execute("DELETE FROM account_requests WHERE created < ?", (self.clock() - ASK_DAYS * 86400,))
            if user is not None:
                db.execute("DELETE FROM account_requests WHERE user = ?", (user["id"],))          # the newest counts
            elif db.execute("SELECT count(*) FROM account_requests WHERE user IS NULL").fetchone()[0] >= ASK_OPEN:
                raise AccountError("too many requests are waiting; please write to us instead")
            db.execute("INSERT INTO account_requests (user, name, role, data, created) VALUES (?, ?, ?, ?, ?)",
                       (user and user["id"], name, role, json.dumps({**clean, "reason": reason}, ensure_ascii=False), self.clock()))
            admins = [r["id"] for r in db.execute("SELECT id FROM users WHERE role = 'admin' AND enabled = 1")]
            self._tell(db, admins, f"{name} asks for the permissions {role}" if user else f"{clean['full_name']} asks for an account ({role})", "#/admin/users", "accounts", sender=name if user else clean['full_name'])
            if user is not None:
                self._tell(db, [user["id"]], f"Your wish for the permissions {role} was received", "#/account")

    def account_requests(self) -> list[dict]:
        with self._db() as db:
            db.execute("DELETE FROM account_requests WHERE created < ?", (self.clock() - ASK_DAYS * 86400,))
            rows = db.execute("SELECT a.id, a.name, a.role, a.data, a.created, a.user IS NOT NULL AS has, u.permissions AS now FROM account_requests a LEFT JOIN users u ON u.id = a.user ORDER BY a.id").fetchall()
        return [{**json.loads(r["data"]), "id": r["id"], "name": r["name"], "permissions": renamed(_OLD_ROLES.get(r["role"], r["role"].split())), "created": r["created"],
                 "has": bool(r["has"]), "now": (r["now"] or "").split()} for r in rows]

    def _answer_account(self, admin: dict, data: dict) -> dict:
        """Approved: an invitation to hand over, or the permissions added. Either way the request itself is deleted."""
        row = next((r for r in self.account_requests() if r["id"] == data.get("id") and not isinstance(data.get("id"), bool)), None)
        if row is None:
            raise AccountError("no such request: perhaps answered already")
        note, out = data["note"].strip()[:500] if isinstance(data.get("note"), str) else "", {"who": f"{'approved' if data.get('approve') else 'denied'} {row['name']}"}
        if data.get("approve"):
            given = permission_list(data.get("permissions", row["permissions"]))
            if "admin" in given:
                raise AccountError("admin is given in the account's row, not by answering a request")
            role = " ".join(given)
            if row["has"]:
                if "admin" in row["now"]:
                    raise AccountError("this is an admin now")
                self.set_permissions(row["name"], set(row["now"]) | set(given))
            else:
                name = (data["name"] if isinstance(data.get("name"), str) and data["name"].strip() else row["name"]).strip()
                if name.lower() in {u["name"].lower() for u in self.users()}:
                    raise AccountError(f"the name {name} is taken: give another")
                out["token"], out["name"] = self.invite(name, given), name
                with self._db() as db:
                    new = db.execute("SELECT id FROM users WHERE name = ? COLLATE NOCASE", (name,)).fetchone()["id"]
                    db.execute("INSERT OR IGNORE INTO profiles (user, profile) VALUES (?, ?)", (new, json.dumps({k: row[k] for k in ("full_name", "affiliation", "contact_email") if row.get(k)}, ensure_ascii=False)))
                    if row.get("contact_email") and EMAIL.fullmatch(row["contact_email"]):       # the link goes to them directly; the admin still sees it
                        db.execute("UPDATE profiles SET settings = ? WHERE user = ?", (json.dumps({"email": row["contact_email"], "email_verified": False, "email_notices": False}), new))
                        if self._mail(db, row["contact_email"], "invite", "Your account at the HYPSO Data Portal", self._letter(
                                f"Hello {row.get('full_name') or name},\n\nYour account at the HYPSO Data Portal is ready. Your name to sign in with is {name}. "
                                f"Choose your password here:\n\n{self.link('#/join/' + out['token'])}\n\nThe link works once, for {INVITE_DAYS} days."
                                + (f"\n\nFrom the admin: {note}" if note else "")), new):
                            out["mailed"] = row["contact_email"]
                out["who"] += f" as {name}"
            out["who"] += f", {role or 'no permissions'}"
        with self._db() as db:
            db.execute("DELETE FROM account_requests WHERE id = ?", (row["id"],))
            if row["has"]:
                person = db.execute("SELECT id FROM users WHERE name = ? COLLATE NOCASE", (row["name"],)).fetchone()
                self._tell(db, [person["id"]], (f"You have the permissions {role} now" if data.get("approve") else f"Your wish for the permissions {' '.join(row['permissions'])} was denied") + (f". {note}" if note else ""), "#/account", sender=admin["name"])
        return out

    # ---- signing in
    def _set_password(self, db, user: int, password: str) -> None:
        if not MIN_PASSWORD <= len(password) <= MAX_PASSWORD:
            raise AccountError(f"the password must have {MIN_PASSWORD} to {MAX_PASSWORD} characters")
        db.execute("UPDATE users SET password = ? WHERE id = ?", (hash_password(password), user))
        db.execute("DELETE FROM sessions WHERE user = ?", (user,))

    def _session(self, db, user: int) -> str:
        ends = db.execute("SELECT expires FROM users WHERE id = ?", (user,)).fetchone()["expires"]
        if ends is not None and ends <= self.clock():
            raise AccountError(f"this account expired on {time.strftime('%Y-%m-%d', time.gmtime(ends))}: ask an admin of the portal to extend it")
        token = secrets.token_urlsafe(32)
        db.execute("DELETE FROM sessions WHERE expires < ?", (self.clock(),))
        db.execute("INSERT INTO sessions VALUES (?, ?, ?, ?)", (digest(token), user, self.clock(), self.clock() + SESSION_DAYS * 86400))
        db.execute("UPDATE users SET last_login = ? WHERE id = ?", (self.clock(), user))
        return token

    def join(self, token: str, password: str) -> str:
        """Set the password with an invitation; the session's token."""
        with self._db() as db:
            row = db.execute("SELECT i.user, u.enabled FROM invites i JOIN users u ON u.id = i.user WHERE i.token = ? AND i.expires > ?",
                             (digest(token), self.clock())).fetchone()
            if row is None or not row["enabled"]:
                raise AccountError("this invitation is not valid (any more)")
            self._set_password(db, row["user"], password)
            db.execute("UPDATE users SET api_only = 0 WHERE id = ?", (row["user"],))      # a key-only account that now has a password (docs/API_KEYS.md)
            db.execute("DELETE FROM invites WHERE user = ?", (row["user"],))
            sent = db.execute("SELECT address FROM mails WHERE user = ? AND kind = 'invite' AND state = 'sent' ORDER BY id DESC LIMIT 1", (row["user"],)).fetchone()
            settings = self._settings(db, row["user"])
            if sent and settings.get("email", "").lower() == sent["address"].lower():                # the link reached that address
                db.execute("UPDATE profiles SET settings = ? WHERE user = ?", (json.dumps({**settings, "email_verified": True}), row["user"]))
            return self._session(db, row["user"])

    def healthy(self) -> bool:
        """The database answers."""
        try:
            with self._db() as db:
                db.execute("SELECT 1").fetchone()
            return True
        except sqlite3.Error:
            return False

    def login(self, name: str, password: str, address: str = "") -> str:
        """The session's token. After 5 failures of a name or an address: 15 minutes of pause."""
        name, now = name.strip()[:64], self.clock()
        keys = [k for k in (f"n:{name.lower()}", f"a:{address}" if address else None) if k]
        with self.lock:
            for k in list(self.failures):
                self.failures[k] = [t for t in self.failures[k] if now - t < 900]
                if not self.failures[k]:
                    del self.failures[k]
            if any(len(self.failures.get(k, [])) >= (5 if k[0] == "n" else 20) for k in keys):
                raise AccountError("too many attempts; try again in 15 minutes")
            for k in keys:                               # counted before the check, so parallel attempts count too
                self.failures.setdefault(k, []).append(now)
        with self._db() as db:
            row = db.execute("SELECT id, password FROM users WHERE name = ? COLLATE NOCASE AND enabled = 1", (name,)).fetchone()
            if not check_password(password[:MAX_PASSWORD], row["password"] if row else None):
                raise AccountError("wrong name or password")
            with self.lock:
                for k in keys:
                    self.failures.pop(k, None)
            return self._session(db, row["id"])

    def user(self, token: str | None) -> dict | None:
        if not token:
            return None
        with self._db() as db:
            row = db.execute("SELECT u.id, u.name, u.role, u.permissions, u.last_seen, u.api_only FROM sessions s JOIN users u ON u.id = s.user "
                             "WHERE s.token = ? AND s.expires > ? AND u.enabled = 1 AND (u.expires IS NULL OR u.expires > ?)", (digest(token), self.clock(), self.clock())).fetchone()
            if row and (row["last_seen"] or 0) < self.clock() - 300:             # to five minutes
                db.execute("UPDATE users SET last_seen = ? WHERE id = ?", (self.clock(), row["id"]))
        return self._who(row)

    @staticmethod
    def _who(row) -> dict | None:
        """A signed-in person as the server passes them around (from a row with id, name, permissions, api_only)."""
        if not row:
            return None
        given = set((row["permissions"] or "").split())
        allowed = effective(given)
        return {"id": row["id"], "name": row["name"], "role": role_of(given), "permissions": sorted(allowed, key=list(PERMISSIONS).index),
                "approves": [k for k in KINDS if f"approve_{k}" in given], "publishes": "publish" in allowed, "starts": "start_processing" in allowed,
                "api_only": bool(row["api_only"])}

    def logout(self, token: str, everywhere: bool = False) -> None:
        with self._db() as db:
            if everywhere:
                db.execute("DELETE FROM sessions WHERE user = (SELECT user FROM sessions WHERE token = ?)", (digest(token),))
            db.execute("DELETE FROM sessions WHERE token = ?", (digest(token),))

    def change_password(self, user: dict, old: str, new: str) -> str:
        with self._db() as db:
            row = db.execute("SELECT password FROM users WHERE id = ?", (user["id"],)).fetchone()
            if not check_password(old[:MAX_PASSWORD], row["password"]):
                raise AccountError("the old password is wrong")
            self._set_password(db, user["id"], new)
            return self._session(db, user["id"])

    # ---- datasets of users: private, shared with people, or (by admins and publishers) visible to everyone
    @staticmethod
    def _drop_set(db, collection: int) -> None:
        for table in ("set_items", "set_people"):
            db.execute(f"DELETE FROM {table} WHERE collection = ?", (collection,))
        db.execute("DELETE FROM sets WHERE id = ?", (collection,))

    def sets(self, user: dict | None) -> list[dict]:
        """Those this person may see; without signing in, the ones for everyone."""
        me = user["id"] if user else -1
        with self._db() as db:
            rows = db.execute("SELECT s.*, u.name AS owner_name, p.edit FROM sets s JOIN users u ON u.id = s.owner LEFT JOIN set_people p ON p.collection = s.id AND p.user = ? "
                              "WHERE s.everyone = 1 OR s.owner = ? OR p.user IS NOT NULL ORDER BY s.name COLLATE NOCASE", (me, me)).fetchall()
            out, fav = [], self._favourites_id(db, me)
            for r in rows:
                mine = r["owner"] == me
                out.append({"id": r["id"], "name": r["name"], "favourites": mine and r["id"] == fav, "description": r["description"], "owner": r["owner_name"], "everyone": bool(r["everyone"]), "mine": mine,
                            "edit": mine or bool(r["edit"]), "shared": r["edit"] is not None, "created": r["created"], "changed": r["changed"],
                            "captures": [x[0] for x in db.execute("SELECT capture FROM set_items WHERE collection = ? ORDER BY capture", (r["id"],))],
                            "people": [dict(x) for x in db.execute("SELECT u.name, p.edit FROM set_people p JOIN users u ON u.id = p.user WHERE p.collection = ? ORDER BY u.name", (r["id"],))] if mine else []})
        return out

    def _my_set(self, user: dict, collection, owner: bool = True) -> dict:
        found = next((x for x in self.sets(user) if x["id"] == collection), None) if isinstance(collection, int) and not isinstance(collection, bool) else None
        if found is None or not (found["mine"] or (not owner and found["edit"])):
            raise AccountError("no such dataset of yours")
        return found

    @staticmethod
    def _set_texts(data: dict) -> tuple[str, str]:
        name, text = data.get("name"), data.get("description", "")
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80 or not isinstance(text, str) or len(text) > 2000:
            raise AccountError("a dataset needs a name (at most 80 characters); description at most 2000")
        return name.strip(), text.strip()

    @staticmethod
    def _set_captures(value) -> list[str]:
        if not isinstance(value, list) or len(value) > 5000 or not all(isinstance(c, str) and re.fullmatch(r"[A-Za-z0-9_.-]{3,120}", c) for c in value):
            raise AccountError("captures: a list of at most 5000 names")
        return value

    def add_set(self, user: dict, data: dict) -> int:
        if "datasets" not in user["permissions"]:
            raise AccountError("your account cannot make datasets")
        (name, text), captures = self._set_texts(data), self._set_captures(data.get("captures", []))
        if data.get("everyone") and not user["publishes"]:
            raise AccountError("you may not make datasets for everyone")
        with self._db() as db:
            if db.execute("SELECT count(*) FROM sets WHERE owner = ?", (user["id"],)).fetchone()[0] >= 200:
                raise AccountError("200 datasets at most")
            new = db.execute("INSERT INTO sets (owner, name, description, everyone, created, changed) VALUES (?, ?, ?, ?, ?, ?)",
                             (user["id"], name, text, 1 if data.get("everyone") else 0, self.clock(), self.clock())).lastrowid
            db.executemany("INSERT OR IGNORE INTO set_items VALUES (?, ?)", [(new, c) for c in captures])
        if data.get("everyone"):
            self.note(user["name"], "publish dataset", name)
        return new

    def change_set(self, user: dict, data: dict) -> None:
        before, (name, text), everyone = self._my_set(user, data.get("id")), self._set_texts(data), bool(data.get("everyone"))
        if before["favourites"] and name != self.FAVOURITES:
            raise AccountError("Favourites keeps its name")
        if everyone and not before["everyone"] and not user["publishes"]:
            raise AccountError("you may not make datasets for everyone")
        with self._db() as db:
            db.execute("UPDATE sets SET name = ?, description = ?, everyone = ?, changed = ? WHERE id = ?", (name, text, int(everyone), self.clock(), before["id"]))
        if everyone != before["everyone"]:
            self.note(user["name"], "publish dataset" if everyone else "unpublish dataset", name)

    FAVOURITES = "Favourites"

    def _favourites_id(self, db, owner: int) -> int | None:
        """One's Favourites (the first own dataset of that name): it cannot be deleted or renamed."""
        row = db.execute("SELECT id FROM sets WHERE owner = ? AND name = ? ORDER BY id LIMIT 1", (owner, self.FAVOURITES)).fetchone()
        return row["id"] if row else None

    def favourites(self, user: dict, captures, on: bool) -> int | None:
        """The heart on a capture (TODO 64): its private dataset "Favourites", made at the first heart; also for people who may
        not make datasets otherwise. Returns the dataset's id (None when there is none and nothing was added)."""
        captures = self._set_captures(captures)
        with self._db() as db:
            row = self._favourites_id(db, user["id"])
            row = {"id": row} if row else None
            if row is None:
                if not on:
                    return None
                if db.execute("SELECT count(*) FROM sets WHERE owner = ?", (user["id"],)).fetchone()[0] >= 200:
                    raise AccountError("200 datasets at most")
                row = {"id": db.execute("INSERT INTO sets (owner, name, description, everyone, created, changed) VALUES (?, ?, ?, 0, ?, ?)",
                                        (user["id"], self.FAVOURITES, "Captures with a heart (♥ Favourite). Only you see it, unless you share it.", self.clock(), self.clock())).lastrowid}
            if on:
                db.executemany("INSERT OR IGNORE INTO set_items VALUES (?, ?)", [(row["id"], c) for c in captures])
            else:
                db.executemany("DELETE FROM set_items WHERE collection = ? AND capture = ?", [(row["id"], c) for c in captures])
            if db.execute("SELECT count(*) FROM set_items WHERE collection = ?", (row["id"],)).fetchone()[0] > 5000:
                raise AccountError("5000 captures at most")
            db.execute("UPDATE sets SET changed = ? WHERE id = ?", (self.clock(), row["id"]))
            return row["id"]

    def set_items(self, user: dict, data: dict) -> None:
        """Add and remove captures: the owner, and people it is shared with for editing."""
        found, add, remove = self._my_set(user, data.get("id"), owner=False), self._set_captures(data.get("add", [])), self._set_captures(data.get("remove", []))
        with self._db() as db:
            db.executemany("INSERT OR IGNORE INTO set_items VALUES (?, ?)", [(found["id"], c) for c in add])
            db.executemany("DELETE FROM set_items WHERE collection = ? AND capture = ?", [(found["id"], c) for c in remove])
            if db.execute("SELECT count(*) FROM set_items WHERE collection = ?", (found["id"],)).fetchone()[0] > 5000:
                raise AccountError("5000 captures at most")
            db.execute("UPDATE sets SET changed = ? WHERE id = ?", (self.clock(), found["id"]))

    def share_set(self, user: dict, data: dict) -> None:
        """With one person: to look, to edit, or (off) no longer."""
        found = self._my_set(user, data.get("id"))
        name = data["user"].strip() if isinstance(data.get("user"), str) else ""
        with self._db() as db:
            person = db.execute("SELECT id FROM users WHERE name = ? COLLATE NOCASE", (name,)).fetchone()
            if person is None or person["id"] == user["id"]:
                raise AccountError("no such person")
            had = db.execute("SELECT 1 FROM set_people WHERE collection = ? AND user = ?", (found["id"], person["id"])).fetchone()
            if data.get("off"):
                db.execute("DELETE FROM set_people WHERE collection = ? AND user = ?", (found["id"], person["id"]))
                return
            db.execute("INSERT INTO set_people VALUES (?, ?, ?) ON CONFLICT (collection, user) DO UPDATE SET edit = excluded.edit", (found["id"], person["id"], 1 if data.get("edit") else 0))
            if not had:
                self._tell(db, [person["id"]], f"{user['name']} shares the dataset {found['name']} with you", f"#/sets/{found['id']}", "shares", sender=user["name"])

    def delete_set(self, user: dict, collection) -> None:
        """One's own; admins also those for everyone."""
        found = next((x for x in self.sets(user) if x["id"] == collection), None) if isinstance(collection, int) else None
        if found is None or not (found["mine"] or (user["role"] == "admin" and found["everyone"])):
            raise AccountError("no such dataset of yours")
        if found["favourites"] or (not found["mine"] and found["name"] == self.FAVOURITES):
            raise AccountError("Favourites cannot be deleted; take the hearts off its captures instead")
        with self._db() as db:
            self._drop_set(db, found["id"])
        if not found["mine"]:
            self.note(user["name"], "delete dataset", f"{found['name']} of {found['owner']}")

    # ---- saved orders
    def orders(self, user: dict) -> list[dict]:
        with self._db() as db:
            rows = db.execute("SELECT id, name, created, items, kinds FROM orders WHERE user = ? ORDER BY created DESC", (user["id"],)).fetchall()
        return [{**dict(r), "items": json.loads(r["items"]), "kinds": json.loads(r["kinds"])} for r in rows]

    @staticmethod
    def _limit(name: str, value):
        """A limit from the admin page: None (the default holds) or a number, 0 for no limit."""
        most = ORDER_LIMITS[name][1]
        if value is not None and (not isinstance(value, int) or isinstance(value, bool) or not 0 <= value <= most):
            raise AccountError(f"limits are whole numbers from 0 (no limit) to {most}")
        return value

    def order_defaults(self) -> dict:
        with self._db() as db:
            kept = {r["name"]: r["value"] for r in db.execute("SELECT name, value FROM options")}
        return {k: kept.get(k, v[0]) for k, v in ORDER_LIMITS.items()}

    def order_limits(self, user: dict | None) -> dict:
        """max captures in one order, minutes between two (0: no limit), and until when the next one has to wait (0: not). One's own
        limits come before the defaults; admins have none unless they are given some."""
        default = self.order_defaults()
        if user is None:
            return {"max": default["order_max"], "wait": default["order_wait"], "until": 0}
        with self._db() as db:
            own = db.execute("SELECT order_max, order_wait, last_order FROM users WHERE id = ?", (user["id"],)).fetchone()
        value = lambda k: own[k] if own[k] is not None else 0 if user["role"] == "admin" else default[k]  # noqa: E731
        until = own["last_order"] + 60 * value("order_wait") if own["last_order"] else 0
        return {"max": value("order_max"), "wait": value("order_wait"), "until": until if value("order_wait") and until > self.clock() else 0}

    def _check_size(self, user: dict, items) -> None:
        most = self.order_limits(user)["max"]
        if most and len(set(items)) > most:
            raise AccountError(f"an order may have at most {most} captures")

    def place_order(self, user: dict, items, kinds) -> None:
        """An order is taken out as a script or list. The same order again is not a new one."""
        ok = lambda x, n: isinstance(x, list) and 0 < len(x) <= n and all(isinstance(v, str) and len(v) <= 120 for v in x)  # noqa: E731
        if "order" not in user["permissions"]:
            raise AccountError("your account cannot order")
        if not self.option("scripts"):
            raise AccountError("downloads by script are switched off")
        if not ok(items, 5000) or not ok(kinds, 100):
            raise AccountError("an order needs captures and files")
        self._check_size(user, items)
        key, now, wait = digest(json.dumps([sorted(set(items)), sorted(set(kinds))])), self.clock(), 60 * self.order_limits(user)["wait"]
        with self._db() as db:
            done = db.execute("UPDATE users SET last_order = ?, last_order_key = ? WHERE id = ? AND last_order_key != ? AND (last_order IS NULL OR last_order + ? <= ?)",
                              (now, key, user["id"], key, wait, now)).rowcount
            last = db.execute("SELECT last_order, last_order_key FROM users WHERE id = ?", (user["id"],)).fetchone()
        if not done and last["last_order_key"] != key:
            raise AccountError(f"the next order is possible in {max(1, round((last['last_order'] + wait - now) / 60))} min")

    def save_order(self, user: dict, name, items, kinds) -> int:
        ok = lambda x, n: isinstance(x, list) and len(x) <= n and all(isinstance(v, str) and len(v) <= 120 for v in x)  # noqa: E731
        if "order" not in user["permissions"]:
            raise AccountError("your account cannot save orders")
        if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80 or not ok(items, 5000) or not items or not ok(kinds, 100):
            raise AccountError("an order needs a name and captures")
        self._check_size(user, items)
        with self._db() as db:
            if db.execute("SELECT count(*) FROM orders WHERE user = ?", (user["id"],)).fetchone()[0] >= 200:
                raise AccountError("200 orders at most: delete some")
            return db.execute("INSERT INTO orders (user, name, created, items, kinds) VALUES (?, ?, ?, ?, ?)",
                              (user["id"], name.strip(), self.clock(), json.dumps(items), json.dumps(kinds))).lastrowid

    # ---- profile (shown to who decides on requests) and settings (private)
    def profile(self, user: dict) -> dict:
        with self._db() as db:
            row = db.execute("SELECT profile, settings FROM profiles WHERE user = ?", (user["id"],)).fetchone()
            dates = db.execute("SELECT created, last_login, email_login FROM users WHERE id = ?", (user["id"],)).fetchone()
            sessions = db.execute("SELECT count(*) FROM sessions WHERE user = ? AND expires > ?", (user["id"], self.clock())).fetchone()[0]
        return {"name": user["name"], "role": user["role"], "approves": user["approves"], "created": dates["created"], "last_login": dates["last_login"],
                "sessions": sessions, "email_login": dates["email_login"] or "", "profile": json.loads(row["profile"]) if row else {}, "settings": json.loads(row["settings"]) if row else {},
                "topics": [{"key": k, "label": label} for k, label, who in TOPICS if who == "all" or (who == "approvers" and (user.get("approves") or user["role"] == "admin")) or (who == "admins" and user["role"] == "admin")]}

    def _keep(self, user: dict, column: str, value: dict) -> None:
        with self._db() as db:
            db.execute("INSERT INTO profiles (user) VALUES (?) ON CONFLICT (user) DO NOTHING", (user["id"],))
            db.execute(f"UPDATE profiles SET {column} = ? WHERE user = ?", (json.dumps(value, ensure_ascii=False), user["id"]))

    def set_profile(self, user: dict, data: dict) -> None:
        clean = {}
        for key, longest in PROFILE.items():
            value = data.get(key, "")
            if not isinstance(value, str) or len(value) > longest or any(ord(c) < 32 and c not in "\n\t" for c in value):
                raise AccountError(f"{key.replace('_', ' ')}: at most {longest} characters")
            if value.strip():
                clean[key] = value.strip()
        if "contact_email" in clean and not EMAIL.fullmatch(clean["contact_email"]):
            raise AccountError("the contact e-mail address does not look right")
        if "website" in clean and not re.fullmatch(r"https?://[^\s<>\"']+", clean["website"]):
            raise AccountError("the website must start with http:// or https://")
        self._keep(user, "profile", clean)

    def _set_address(self, user: dict, email: str, by: str) -> bool:
        """An admin sets someone's e-mail address: kept unconfirmed, and a link to confirm it goes to the new address.
        Whether it was sent; nothing when it is the same."""
        email = email.strip()
        if email and (len(email) > 254 or not EMAIL.fullmatch(email)):
            raise AccountError("the e-mail address does not look right")
        if not email and user["role"] != "admin":
            raise AccountError(f"{user['name']} needs an e-mail address (only an admin's may be empty)")
        with self._db() as db:
            old, login = self._settings(db, user["id"]), db.execute("SELECT email_login FROM users WHERE id = ?", (user["id"],)).fetchone()["email_login"]
            if email.lower() == old.get("email", "").lower():
                return False
            if login:
                raise AccountError(f"{user['name']} signs in with the address {login}, which stays as it is")
            db.execute("INSERT INTO profiles (user) VALUES (?) ON CONFLICT (user) DO NOTHING", (user["id"],))
            db.execute("UPDATE profiles SET settings = ? WHERE user = ?", (json.dumps({**old, "email": email, "email_verified": False}, ensure_ascii=False), user["id"]))
            if not email:
                return False
            token = self._token(db, "verify", user["id"], email)
            return self._mail(db, email, "verify", "Confirm your e-mail address", self._letter(
                f"Hello {user['name']},\n\n{by}, an admin of the HYPSO Data Portal, set this as the e-mail address of your account. Please confirm it:\n\n"
                f"{self.link('#/verify/' + token)}\n\nThe link works once, for two days. If this is not your account, you can ignore this message."), user["id"])

    def _force_reset(self, admin: dict, data: dict) -> dict:
        """The passwords of one account, of everyone with a role, or of all are cleared (not the admin's own; accounts that
        sign in with a mailed link have none); their sessions and links end. With ``mail``, each gets a link to choose a
        new one at their confirmed address. Who was reset, who was mailed, who has no confirmed address."""
        scope, users = data.get("scope"), self.users()
        if scope == "account":
            chosen = [u for u in users if u["name"].lower() == str(data.get("name", "")).strip().lower()]
            if not chosen:
                raise AccountError("no such account")
        elif scope == "role":
            if data.get("role") not in ROLES:
                raise AccountError("roles: " + ", ".join(ROLES))
            chosen = [u for u in users if u["role"] == data["role"]]
        elif scope == "all":
            chosen = users
        else:
            raise AccountError("scope: account, role or all")
        chosen = [u for u in chosen if u["name"] != admin["name"]]
        if scope == "account" and not chosen:
            raise AccountError("not your own account here (use your account page)")
        reset, mailed, unmailed = [], [], []
        for u in chosen:
            with self._db() as db:
                row = db.execute("SELECT id, email_login FROM users WHERE name = ? COLLATE NOCASE", (u["name"],)).fetchone()
                if row["email_login"]:
                    continue
                db.execute("UPDATE users SET password = NULL WHERE id = ?", (row["id"],))
                for table in ("sessions", "invites"):
                    db.execute(f"DELETE FROM {table} WHERE user = ?", (row["id"],))
            reset.append(u["name"])
            if data.get("mail"):
                if u["email"] and u["email_verified"]:
                    token = self.invite(u["name"])       # the existing account keeps its permissions
                    with self._db() as db:
                        self._mail(db, u["email"], "reset", "Choose a new password for the HYPSO Data Portal", self._letter(
                            f"Hello,\n\nAn admin of the HYPSO Data Portal has reset the password of your account {u['name']}; the old one no longer works. "
                            f"Choose a new one here:\n\n{self.link('#/join/' + token)}\n\nThe link works once, for {INVITE_DAYS} days. "
                            "After that, use \"Forgot your password?\" on the sign-in page."), row["id"])
                    mailed.append(u["name"])
                else:
                    unmailed.append(u["name"])
        return {"scope": f"{scope} {data.get('name') or data.get('role') or ''}".strip(), "reset": reset, "mailed": mailed, "unmailed": unmailed}

    def expiry_notices(self) -> int:
        """(the worker, hourly) Once, EXPIRY_WARN_DAYS before: the Inbox, and a mail to the confirmed address. How many."""
        now, told = self.clock(), 0
        with self._db() as db:
            rows = db.execute("SELECT id, name, expires FROM users WHERE enabled = 1 AND expires IS NOT NULL AND expires > ? AND expires <= ? AND expiry_warned IS NULL",
                              (now, now + EXPIRY_WARN_DAYS * 86400)).fetchall()
            for r in rows:
                day, settings = time.strftime("%Y-%m-%d", time.gmtime(r["expires"])), self._settings(db, r["id"])
                text = f"Your account {r['name']} expires on {day} (UTC). To keep it, ask an admin of the portal to extend it."
                mailed = bool(settings.get("email") and settings.get("email_verified")) and self._mail(db, settings["email"], "expiry", f"HYPSO Data Portal: your account expires on {day}", self._letter(
                    f"Hello,\n\n{text} You can reach them through Contact: {self.link('#/contact')}\n\nAfter that day you cannot sign in; what is yours is kept until an admin removes the account."), r["id"])
                self._tell(db, [r["id"]], text, "#/account", mail=not mailed)
                db.execute("UPDATE users SET expiry_warned = ? WHERE id = ?", (now, r["id"]))
                told += 1
        return told

    def needs_email(self, user: dict | None) -> bool:
        """An account other than an admin's without an e-mail address (made before addresses were needed): asked to add one."""
        if not user or user["role"] == "admin" or user.get("api_only"):
            return False
        with self._db() as db:
            return not self._settings(db, user["id"]).get("email")

    def set_settings(self, user: dict, data: dict) -> dict:
        """The address and whether to get notices by e-mail. A new address gets a link to confirm it; nothing else is sent to it
        before. ``resend``: the link again."""
        email = data.get("email", "")
        if not isinstance(email, str) or (email.strip() and (len(email) > 254 or not EMAIL.fullmatch(email.strip()))):
            raise AccountError("the e-mail address does not look right")
        email, sent = email.strip(), False
        with self._db() as db:
            old, login = self._settings(db, user["id"]), db.execute("SELECT email_login FROM users WHERE id = ?", (user["id"],)).fetchone()["email_login"]
            same = email.lower() == old.get("email", "").lower()
            topics = {**(old.get("topics") or {}), **{k: bool(v) for k, v in (data.get("topics") or {}).items() if k in {t[0] for t in TOPICS}}} if isinstance(data.get("topics", {}), dict) else old.get("topics") or {}
            if login and not same:
                raise AccountError("this account signs in with its e-mail address, which stays as it is")
            if not email and user["role"] != "admin":
                raise AccountError("your account needs an e-mail address (only an admin's may have none)")
            verified = bool(email and same and old.get("email_verified"))
            db.execute("INSERT INTO profiles (user) VALUES (?) ON CONFLICT (user) DO NOTHING", (user["id"],))
            db.execute("UPDATE profiles SET settings = ? WHERE user = ?", (json.dumps({"email": email, "email_verified": verified, "email_notices": bool(data.get("email_notices")), **({"topics": topics} if topics else {})}, ensure_ascii=False), user["id"]))
            if email and not verified and (not same or data.get("resend")):
                if self._often(f"v:{user['id']}", 5):
                    raise AccountError("too many confirmation links; please try again in an hour")
                token = self._token(db, "verify", user["id"], email)
                sent = self._mail(db, email, "verify", "Confirm your e-mail address", self._letter(
                    f"Hello {user['name']},\n\nPlease confirm that this is your address for the HYPSO Data Portal:\n\n{self.link('#/verify/' + token)}\n\n"
                    "The link works once, for two days. If you did not ask for this, you can ignore this message."), user["id"])
        return {"verified": verified, "sent": sent}

    # ---- e-mail: the queue (sent by the worker), the mailed one-time links
    def link(self, path: str) -> str:
        return f"{self.site}/{path}" if self.site else path

    def _mail_link(self, name: str, token: str, address: str, new: bool) -> str:
        """The one-time link of an invitation (new) or a reset, mailed by the admin's choice: to ``address``, or for a reset
        without one to the account's own address. A new account keeps the address (not confirmed yet). The address, if queued."""
        with self._db() as db:
            user = db.execute("SELECT id FROM users WHERE name = ? COLLATE NOCASE", (name,)).fetchone()["id"]
            settings = self._settings(db, user)
            if not address:
                address = settings.get("email", "") if not new else ""
            if not address:
                return ""
            if new or not settings.get("email"):
                db.execute("INSERT INTO profiles (user) VALUES (?) ON CONFLICT (user) DO NOTHING", (user,))
                db.execute("UPDATE profiles SET settings = ? WHERE user = ?", (json.dumps({**settings, "email": address, "email_verified": False, "email_notices": bool(settings.get("email_notices"))}, ensure_ascii=False), user))
            what = (f"An account at the HYPSO Data Portal has been made for you. Your name to sign in with is {name}. Choose your password here:"
                    if new else f"Here is a link to set a new password for your account {name} at the HYPSO Data Portal:")
            return address if self._mail(db, address, "invite" if new else "reset", "Your account at the HYPSO Data Portal" if new else "A new password for the HYPSO Data Portal",
                              self._letter(f"Hello,\n\n{what}\n\n{self.link('#/join/' + token)}\n\nThe link works once, for {INVITE_DAYS} days. "
                                           "If you did not expect this, ignore it."), user) else ""

    def _letter(self, text: str) -> str:
        return f"{text}\n\n-- \nHYPSO Data Portal{chr(10) + self.site if self.site else ''}\nThis message was sent automatically.\n"

    def _settings(self, db, user: int) -> dict:
        row = db.execute("SELECT settings FROM profiles WHERE user = ?", (user,)).fetchone()
        return json.loads(row["settings"]) if row else {}

    def _mail(self, db, address: str, kind: str, subject: str, body: str, user: int | None = None) -> bool:
        """Into the queue; over the limits it is kept as dropped (not sent). Whether it will be sent."""
        now = self.clock()
        day = db.execute("SELECT count(*) FROM mails WHERE time > ? AND state != 'dropped'", (now - 86400,)).fetchone()[0]
        hour = db.execute("SELECT count(*) FROM mails WHERE lower(address) = lower(?) AND time > ? AND state != 'dropped'", (address, now - 3600)).fetchone()[0]
        ok = day < MAIL_DAY and hour < MAIL_ADDRESS_HOUR
        db.execute("INSERT INTO mails (time, user, address, kind, subject, body, state, error) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                   (now, user, address, kind, subject[:200], body, "waiting" if ok else "dropped", "" if ok else "over the limits"))
        return ok

    def _token(self, db, kind: str, user: int | None, address: str) -> str:
        token = secrets.token_urlsafe(32)
        db.execute("DELETE FROM tokens WHERE expires < ?", (self.clock(),))
        db.execute("DELETE FROM tokens WHERE kind = ? AND lower(address) = lower(?)", (kind, address))      # the newest link counts
        db.execute("INSERT INTO tokens VALUES (?, ?, ?, ?, ?)", (digest(token), kind, user, address, self.clock() + TOKEN_MINUTES[kind] * 60))
        return token

    def _take(self, db, kind: str, token) -> sqlite3.Row:
        """The link used: it works once (unless what follows fails: then the whole is undone)."""
        row = db.execute("SELECT user, address FROM tokens WHERE token = ? AND kind = ? AND expires > ?", (digest(str(token)), kind, self.clock())).fetchone()
        if row is None:
            raise AccountError("this link is not valid (any more): please ask for a new one")
        db.execute("DELETE FROM tokens WHERE token = ?", (digest(str(token)),))
        return row

    def _often(self, key: str, most: int) -> bool:
        """Asked for more than so many times in the last hour (and counted)."""
        now = self.clock()
        with self.lock:
            self.tried = {k: t for k, t in ((k, [x for x in t if now - x < 3600]) for k, t in self.tried.items()) if t}
            if len(self.tried.get(key, [])) >= most:
                return True
            self.tried.setdefault(key, []).append(now)
        return False

    def verify_email(self, token) -> str:
        """The address confirmed: its link was opened."""
        with self._db() as db:
            row = self._take(db, "verify", token)
            settings = self._settings(db, row["user"])
            if settings.get("email", "").lower() != row["address"].lower():
                raise AccountError("the address was changed since: please confirm the new one")
            db.execute("UPDATE profiles SET settings = ? WHERE user = ?", (json.dumps({**settings, "email_verified": True}, ensure_ascii=False), row["user"]))
            return row["address"]

    def forgot(self, who: str, address: str = "") -> None:
        """A link to choose a new password, to the account's confirmed address; ``who``: the name or that address. The answer is
        the same whether or not there is such an account."""
        who = who.strip().lower()[:254] if isinstance(who, str) else ""
        if not who or self._often(f"f:{address}", 5) or self._often(f"f:{who}", 3):
            return
        with self._db() as db:
            for r in db.execute("SELECT u.id, u.name, p.settings FROM users u JOIN profiles p ON p.user = u.id WHERE u.enabled = 1 AND u.password IS NOT NULL").fetchall():
                settings = json.loads(r["settings"])
                if settings.get("email_verified") and who in (r["name"].lower(), settings.get("email", "").lower()):
                    token = self._token(db, "reset", r["id"], settings["email"])
                    self._mail(db, settings["email"], "reset", "Choose a new password", self._letter(
                        f"Hello {r['name']},\n\nSomebody, probably you, asked for a new password for your account {r['name']} at the HYPSO Data Portal. "
                        f"Choose it here:\n\n{self.link('#/reset/' + token)}\n\nThe link works once, for two hours. If it was not you, ignore this "
                        "message: your password stays as it is."), r["id"])
                    return

    def reset_password(self, token, password: str) -> str:
        """The new password set with the mailed link; the session's token. The account's other sessions end."""
        with self._db() as db:
            row = self._take(db, "reset", token)
            if not db.execute("SELECT enabled FROM users WHERE id = ?", (row["user"],)).fetchone()["enabled"]:
                raise AccountError("this account is disabled")
            self._set_password(db, row["user"], password)
            return self._session(db, row["user"])

    def signin_ask(self, email: str, address: str = "") -> None:
        """A sign-in link to an address of the allowed domains (portal.serve --email-signin). The first sign-in makes the account."""
        email = email.strip().lower() if isinstance(email, str) else ""
        if not self.signin_domains:
            raise AccountError("signing in by e-mail is not offered here")
        if len(email) > 254 or not EMAIL.fullmatch(email) or email.rsplit("@", 1)[1] not in self.signin_domains:
            raise AccountError("please use an address ending in " + " or ".join("@" + d for d in self.signin_domains))
        if self._often(f"s:{address}", 10) or self._often(f"s:{email}", 3):
            raise AccountError("too many sign-in links asked for; please try again in an hour")
        with self._db() as db:
            token = self._token(db, "signin", None, email)
            if not self._mail(db, email, "signin", "Your sign-in link for the HYPSO Data Portal", self._letter(
                    f"Hello,\n\nSign in to the HYPSO Data Portal with this link:\n\n{self.link('#/signin/' + token)}\n\nIt works once, for "
                    f"{TOKEN_MINUTES['signin']} minutes, and keeps you signed in on that browser for {SESSION_DAYS} days. If you did not ask for it, "
                    "you can ignore this message.")):
                raise AccountError("the portal is sending too many messages just now; please try again later")

    def signin(self, token) -> str:
        """Signed in with a mailed link; the session's token. The account is made the first time, named after the address."""
        with self._db() as db:
            row = self._take(db, "signin", token)
            email = row["address"].lower()
            if email.rsplit("@", 1)[1] not in self.signin_domains:
                raise AccountError("signing in by e-mail is not offered for this address")
            found = db.execute("SELECT id, enabled FROM users WHERE email_login = ?", (email,)).fetchone()
            if found is None:
                name, given = self._free_name(db, email), self.signin_permissions; role = role_of(given)
                db.execute("INSERT INTO users (name, role, permissions, created, email_login, expires) VALUES (?, ?, ?, ?, ?, ?)", (name, role, " ".join(sorted(given, key=list(PERMISSIONS).index)), self.clock(), email, self._lifetime(db, role)))
                user = db.execute("SELECT id FROM users WHERE name = ? COLLATE NOCASE", (name,)).fetchone()["id"]
                db.execute("INSERT OR IGNORE INTO profiles (user, profile, settings) VALUES (?, ?, ?)", (user, json.dumps({"contact_email": email}),
                           json.dumps({"email": email, "email_verified": True, "email_notices": True})))
                db.execute("INSERT INTO audit (time, admin, action, detail) VALUES (?, ?, ?, ?)", (self.clock(), name, "first sign-in by e-mail", f"{email}, {role}"))
            elif not found["enabled"]:
                raise AccountError("this account is disabled: please ask an admin")
            else:
                user = found["id"]
            return self._session(db, user)

    @staticmethod
    def _free_name(db, email: str) -> str:
        base = re.sub(r"[^a-z0-9._-]", "", email.split("@")[0].lower())[:28].lstrip("._-") or "user"
        base = base if len(base) >= 2 else base + "0"
        taken = {r[0] for r in db.execute("SELECT name FROM users WHERE name LIKE ?", (base + "%",))}
        return next(n for n in (base if i == 1 else f"{base}{i}" for i in range(1, 10000)) if n not in taken)

    def mails_waiting(self, most: int = 20) -> list[dict]:
        """For the worker: what is to be sent now (a failed one again after 1, 2, 4 ... minutes)."""
        now = self.clock()
        with self._db() as db:
            rows = [dict(r) for r in db.execute("SELECT id, address, kind, subject, body, tries, done FROM mails WHERE state = 'waiting' ORDER BY id LIMIT ?", (most * 5,))]
        return [r for r in rows if not r["tries"] or now - (r["done"] or 0) >= 60 * 2 ** (r["tries"] - 1)][:most]

    def mail_done(self, mail_id: int, state: str, error: str = "") -> None:
        with self._db() as db:
            db.execute("UPDATE mails SET state = ?, tries = tries + 1, done = ?, error = ? WHERE id = ?", (state, self.clock(), error[:300], mail_id))
            if state != "waiting":                                           # sent or given up: the text (with its one-time links) is not kept
                db.execute("UPDATE mails SET body = '' WHERE id = ?", (mail_id,))

    def mails(self, n: int = 100) -> list[dict]:
        """The newest, for admins: without their text (it holds links)."""
        with self._db() as db:
            return [dict(r) for r in db.execute("SELECT id, time, address, kind, subject, state, tries, error FROM mails ORDER BY id DESC LIMIT ?", (n,))]

    def my_data(self, user: dict) -> dict:
        """Everything kept about this person, without hashes."""
        with self._db() as db:
            audit = [dict(r) for r in db.execute("SELECT time, action, detail FROM audit WHERE admin = ?", (user["name"],))]
            have = db.execute("SELECT 1 FROM sqlite_master WHERE name = 'own_places'").fetchone()
            places = [{**dict(r), "geometry": json.loads(r["geometry"])} for r in db.execute("SELECT name, shape, geometry, colour, note, watch, created, changed FROM own_places WHERE user = ?", (user["id"],))] if have else []
            rated = db.execute("SELECT 1 FROM sqlite_master WHERE name = 'ratings'").fetchone()
            ratings = [dict(r) for r in db.execute("SELECT capture, stars, note, time FROM ratings WHERE user = ?", (user["id"],))] if rated else []
            hid = db.execute("SELECT 1 FROM sqlite_master WHERE name = 'own_hides'").fetchone()
            hidden = [dict(r) for r in db.execute("SELECT capture, reason, time FROM own_hides WHERE user = ?", (user["id"],))] if hid else []
            mails = [dict(r) for r in db.execute("SELECT time, address, kind, subject, state FROM mails WHERE user = ? ORDER BY id", (user["id"],))]
        return {**self.profile(user), "orders": self.orders(user), "requests": self.requests(user), "messages": self.inbox(user), "mails": mails, "asked for": [r for r in self.account_requests() if r["has"] and r["name"] == user["name"]], "datasets": [x for x in self.sets(user) if x["mine"]], "places": places, "ratings": ratings, "hidden captures": hidden, "actions as admin or approver": audit}

    def delete_me(self, user: dict, password: str) -> None:
        with self._db() as db:
            row = db.execute("SELECT password FROM users WHERE id = ?", (user["id"],)).fetchone()
        if row["password"] is not None and not check_password(password[:MAX_PASSWORD], row["password"]):
            raise AccountError("the password is wrong")
        if user["role"] == "admin":
            raise AccountError("admins cannot delete their own account: another admin removes it, or makes you a member first")
        self.remove(user["name"])
        self.note(user["name"], "deleted own account")

    def with_profiles(self, requests: list[dict]) -> list[dict]:
        """The requests, each with its person's profile, for who decides."""
        with self._db() as db:
            known = {r["name"]: json.loads(r["profile"]) for r in db.execute("SELECT u.name, p.profile FROM profiles p JOIN users u ON u.id = p.user")}
        return [{**r, "profile": known.get(r["user"], {})} for r in requests]

    # ---- inbox: what happened to somebody's requests, and new requests for who decides on them
    def _tell(self, db, users, text: str, link: str, topic: str = "mine", mail: bool = True, sender: str = "", kind: str = "") -> None:
        """A notice in the Inbox, and by e-mail to who has notices on, a confirmed address, and this topic chosen (all at first);
        mail=False: the Inbox only (the mail went otherwise). sender: who did what it tells of (empty: the portal); kind: the Inbox's
        kind when the topic and link do not say it (MESSAGE_KINDS)."""
        kind = kind or message_kind(topic, link)
        for user in users:
            db.execute("INSERT INTO messages (user, time, text, link, kind, sender) VALUES (?, ?, ?, ?, ?, ?)", (user, self.clock(), text[:400], link, kind, sender[:64]))
            db.execute("DELETE FROM messages WHERE user = ? AND id NOT IN (SELECT id FROM messages WHERE user = ? ORDER BY id DESC LIMIT 300)", (user, user))
            settings = self._settings(db, user)
            if mail and settings.get("email_notices") and settings.get("email_verified") and settings.get("email") and (settings.get("topics") or {}).get(topic, True):
                self._mail(db, settings["email"], "notice", f"HYPSO Data Portal: {text[:80]}", self._letter(
                    f"{text[:400]}\n\n{self.link(link) if link else ''}\n\nYou get this because e-mail notices are on in your account's settings; you can switch them off there."), user)
        db.execute("DELETE FROM messages WHERE read = 1 AND time < ?", (self.clock() - 180 * 86400,))

    def inbox(self, user: dict) -> list[dict]:
        with self._db() as db:
            return [{**dict(r), "kind": r["kind"] or message_kind("", r["link"])}                     # older ones: their kind from the link
                    for r in db.execute("SELECT id, time, text, link, read, kind, sender FROM messages WHERE user = ? ORDER BY id DESC", (user["id"],))]

    def read_messages(self, user: dict, message=None, unread: bool = False) -> None:
        """One message (an id) or several (a list of ids), or all; unread: marked unread again."""
        with self._db() as db:
            if isinstance(message, list):
                ids = [m for m in message if isinstance(m, int) and not isinstance(m, bool)][:1000]
                db.execute(f"UPDATE messages SET read = ? WHERE user = ? AND id IN ({','.join('?' * len(ids))})", (0 if unread else 1, user["id"], *ids))
            else:
                db.execute("UPDATE messages SET read = ? WHERE user = ? AND (? IS NULL OR id = ?)", (0 if unread else 1, user["id"], message, message))

    def delete_messages(self, user: dict, message=None) -> None:
        """One message (an id) or several (a list of ids), or all that were read."""
        with self._db() as db:
            if isinstance(message, list):
                ids = [m for m in message if isinstance(m, int) and not isinstance(m, bool)][:1000]
                db.execute(f"DELETE FROM messages WHERE user = ? AND id IN ({','.join('?' * len(ids))})", (user["id"], *ids))
            else:
                db.execute("DELETE FROM messages WHERE user = ? AND (id = ? OR (? IS NULL AND read = 1))", (user["id"], message, message))

    @staticmethod
    def _answer_link(kind: str) -> str:
        """Where requests of a kind are answered: processing ones on the Processing queue page (its tab Requests), target ones on Target requests."""
        return "#/queue" if kind == "processing" else "#/account/answer"

    @staticmethod
    def _what(kind: str, data: dict) -> str:
        return f"target {data['name']}" if kind == "target" else f"processing of {len(data['captures'])} capture{'s' if len(data['captures']) > 1 else ''}"

    # ---- requests: kept for a person to decide; nothing starts by itself
    def add_request(self, user: dict, kind, data, known=None, over: str = "") -> int:
        """A request for a person to decide. over: why it was not processed directly (over the allocation), told to who decides."""
        if "request" not in user["permissions"]:
            raise AccountError(f"{over}; your account cannot make requests" if over else "your account cannot make requests")
        clean = check_request(kind, data, known)
        with self._db() as db:
            if db.execute("SELECT count(*) FROM requests WHERE user = ? AND status = 'new'", (user["id"],)).fetchone()[0] >= 50:
                raise AccountError("50 open requests at most")
            new = db.execute("INSERT INTO requests (user, kind, data, created, note) VALUES (?, ?, ?, ?, ?)",
                             (user["id"], kind, json.dumps(clean), self.clock(), over)).lastrowid
            people = db.execute("SELECT id, role, approves FROM users WHERE enabled = 1 AND id != ?", (user["id"],)).fetchall()
            approvers = [p["id"] for p in people if kind in p["approves"].split()]
            admins = [p["id"] for p in people if p["role"] == "admin" and p["id"] not in approvers]
            what = f"New request {new} from {user['name']}: {self._what(kind, clean)}" + (f" ({over})" if over else "")
            self._tell(db, approvers, what, self._answer_link(kind), "decide", sender=user["name"])
            self._tell(db, admins, what + ("" if approvers else " (nobody approves such requests yet)"), self._answer_link(kind), "decide", sender=user["name"])
            self._tell(db, [user["id"]], f"Your request {new} was received: {self._what(kind, clean)}" + (f" (not processed directly: {over})" if over else ""), "#/basket?requests")
            return new

    def add_direct(self, user: dict, data, known=None) -> int:
        """Processing that its person starts themself (permission process): kept as an approved request, done by them. A reason
        is not needed. Nobody else is told; it is in the log."""
        if "process" not in user["permissions"]:
            raise AccountError("your account cannot process directly: send a request")
        clean = check_request("processing", {**data, "reason": data.get("reason") if isinstance(data, dict) and str(data.get("reason") or "").strip() else "processed directly"} if isinstance(data, dict) else data, known)
        with self._db() as db:
            new = db.execute("INSERT INTO requests (user, kind, data, created, status, changed, decided_by, note, direct) VALUES (?, 'processing', ?, ?, 'accepted', ?, ?, 'processed directly', 1)",
                             (user["id"], json.dumps(clean), self.clock(), self.clock(), user["name"])).lastrowid
        self.note(user["name"], "process directly", f"{new}: {self._what('processing', clean)}")
        return new

    def requests(self, user: dict | None = None) -> list[dict]:
        """One person's, or all (for who runs the portal)."""
        with self._db() as db:
            rows = db.execute("SELECT r.id, u.name AS user, r.kind, r.data, r.created, r.status, r.note, r.decided_by, r.unseen, r.edited_by, r.edited, r.direct, r.hidden_own, r.hidden_staff FROM requests r JOIN users u ON u.id = r.user "
                              "WHERE ? IS NULL OR r.user = ? ORDER BY r.id DESC", (user and user["id"], user and user["id"])).fetchall()
        return [{**dict(r), "data": json.loads(r["data"])} for r in rows]

    def to_decide(self, user: dict) -> list[dict]:
        """The requests of others that this person decides on; admins manage all."""
        if user["role"] == "admin":
            return self.with_profiles(self.requests())
        return [r for r in self.with_profiles(self.requests()) if r["kind"] in user["approves"] and r["user"] != user["name"]]

    def counts(self, user: dict) -> dict:
        """What to tell this person: new requests to decide, and answers to their own not looked at yet."""
        with self._db() as db:
            new = db.execute("SELECT kind, count(*) AS n FROM requests WHERE status = 'new' AND user != ? GROUP BY kind", (user["id"],)).fetchall()
            answers = db.execute("SELECT count(*) FROM requests WHERE user = ? AND unseen = 1", (user["id"],)).fetchone()[0]
            unread = db.execute("SELECT count(*) FROM messages WHERE user = ? AND read = 0", (user["id"],)).fetchone()[0]
        return {"decide": sum(r["n"] for r in new if r["kind"] in user["approves"]), "answers": answers, "inbox": unread}

    def seen(self, user: dict) -> None:
        with self._db() as db:
            db.execute("UPDATE requests SET unseen = 0 WHERE user = ?", (user["id"],))

    def decide(self, user: dict, request, approve, note) -> None:
        """An approver's answer to a new request of somebody else. Who answers first decides."""
        if not isinstance(request, int) or isinstance(request, bool) or not isinstance(approve, bool) or not isinstance(note, str) or len(note) > 500:
            raise AccountError("not an answer")
        row = next((r for r in self.requests() if r["id"] == request), None)
        if row is None or row["kind"] not in user["approves"]:
            raise AccountError("you do not decide on this request")
        if row["user"] == user["name"]:
            raise AccountError("somebody else decides on your own requests")
        if not approve and not note.strip():
            raise AccountError("please say why it is denied")
        with self._db() as db:
            if not db.execute("UPDATE requests SET status = ?, note = ?, changed = ?, decided_by = ?, unseen = 1 WHERE id = ? AND status = 'new'",
                              ("accepted" if approve else "rejected", note.strip(), self.clock(), user["name"], request)).rowcount:
                raise AccountError("somebody has already answered this request")
            self._answered(db, request, "approved" if approve else "denied", note.strip(), user["name"])
        self.note(user["name"], "approve" if approve else "deny", str(request))

    def may_edit(self, user: dict, request: dict) -> bool:
        """One's own while nobody has answered; who manages such requests (not their own), until processing is under way or over."""
        if request["user"] == user["name"] and request["status"] == "new":
            return "request" in user["permissions"]
        manages = user["role"] == "admin" or (request["kind"] in user["approves"] and request["user"] != user["name"])
        return manages and request["status"] in ("new", "accepted", "failed", "partial")

    def edit_request(self, user: dict, number, data, known=None) -> None:
        request = self.request(number)
        if not self.may_edit(user, request):
            raise AccountError("this request cannot be changed (any more) by you")
        clean = check_request(request["kind"], data, known)
        if clean == request["data"]:
            return
        with self._db() as db:
            if not db.execute("UPDATE requests SET data = ?, edited_by = ?, edited = ? WHERE id = ? AND status = ?",
                              (json.dumps(clean), user["name"], self.clock(), number, request["status"])).rowcount:
                raise AccountError("the request has been answered or started meanwhile")
            row = db.execute("SELECT user FROM requests WHERE id = ?", (number,)).fetchone()
            changed = ", ".join(k for k in clean if clean[k] != request["data"].get(k))
            if row["user"] != user["id"]:
                self._tell(db, [row["user"]], f"Your request {number} ({self._what(request['kind'], clean)}) was changed by {user['name']}: {changed}", "#/basket?requests", sender=user["name"])
            else:
                people = db.execute("SELECT id, approves FROM users WHERE enabled = 1 AND id != ?", (user["id"],)).fetchall()
                self._tell(db, [p["id"] for p in people if request["kind"] in p["approves"].split()], f"{user['name']} changed request {number} ({self._what(request['kind'], clean)}): {changed}", self._answer_link(request['kind']), sender=user["name"], kind="decide")
        self.note(user["name"], "edit request", f"{number}: {changed}")

    def set_priority(self, number: int, priority: str, by: str) -> None:
        """The queue's priority of a processing request (who starts it sets it; the server checks who)."""
        request = self.request(number)
        data = {k: v for k, v in request["data"].items() if k != "priority"} | ({"priority": priority} if priority != "normal" else {})
        if data == request["data"]:
            return
        setter = self.person(by)
        with self._db() as db:
            db.execute("UPDATE requests SET data = ? WHERE id = ?", (json.dumps(data), number))
            row = db.execute("SELECT user FROM requests WHERE id = ?", (number,)).fetchone()
            if setter is None or row["user"] != setter["id"]:
                self._tell(db, [row["user"]], f"Your request {number} ({self._what('processing', data)}): priority {priority}, set by {by}", "#/basket?requests", sender=by)
        self.note(by, "priority", f"{number}: {priority}")

    def request(self, number) -> dict:
        found = next((r for r in self.requests() if r["id"] == number), None) if isinstance(number, int) and not isinstance(number, bool) else None
        if found is None:
            raise AccountError("no such request")
        return found

    def may_start(self, user: dict, request: dict) -> bool:
        """Who starts approved processing; and one's own direct processing, again after a failure, with the permission process."""
        if request["kind"] != "processing":
            return False
        if request.get("direct") and request["user"] == user["name"] and "process" in user["permissions"]:
            return True
        return bool(user["starts"]) and (user["role"] == "admin" or request["kind"] in user["approves"])

    def claim_start(self, user: dict, number: int, mode: str) -> tuple[dict, str]:
        """Before it is started: the request, and the status to go back to should that fail. Two people cannot both start it."""
        request = self.request(number)
        if not self.may_start(user, request):
            raise AccountError("you may not start processing")
        with self._db() as db:
            if not db.execute("UPDATE requests SET status = ?, changed = ? WHERE id = ? AND status IN ('accepted', 'failed', 'partial')",
                              ("running" if mode == "now" else "queued", self.clock(), number)).rowcount:
                raise AccountError("only approved requests that are not waiting or running can be started")
        return request, request["status"]

    def unclaim(self, number: int, status: str) -> None:
        with self._db() as db:
            db.execute("UPDATE requests SET status = ? WHERE id = ?", (status, number))

    def tell_admins(self, text: str, link: str, topic: str) -> int:
        """Tell every admin something (the Inbox, and mail by their settings for this topic); how many were told."""
        with self._db() as db:
            admins = self._admin_ids(db)
            self._tell(db, admins, text, link, topic)
        return len(admins)

    def _admin_ids(self, db) -> list[int]:
        return [r["id"] for r in db.execute("SELECT id FROM users WHERE enabled = 1 AND (role = 'admin' OR ' ' || coalesce(permissions, '') || ' ' LIKE '% admin %')")]

    def admin_addresses(self, topic: str) -> list[str]:
        """The confirmed addresses of the admins who have e-mail notices on and this topic chosen (for mail sent directly,
        not through the queue: portal.watchdog)."""
        with self._db() as db:
            out = []
            for user in self._admin_ids(db):
                s = self._settings(db, user)
                if s.get("email_notices") and s.get("email_verified") and s.get("email") and (s.get("topics") or {}).get(topic, True):
                    out.append(s["email"])
            return out

    def note_admins(self, text: str, link: str, topic: str = "down") -> None:
        """A note in every admin's Inbox, without mail (it went otherwise)."""
        with self._db() as db:
            self._tell(db, self._admin_ids(db), text, link, topic, mail=False)

    def tell_owner(self, request: int, text: str, link: str = "#/basket?requests") -> None:
        """Tell the person of one request something about it (its analysis pages made)."""
        with self._db() as db:
            row = db.execute("SELECT user FROM requests WHERE id = ?", (request,)).fetchone()
            if row:
                self._tell(db, [row["user"]], text, link)

    def tell_requests(self, numbers, what: str) -> None:
        """Tell the people of these requests news of the queue they are in (paused, stopped, resumed): what, a whole sentence."""
        with self._db() as db:
            for row in db.execute(f"SELECT id, user, kind, data FROM requests WHERE id IN ({','.join('?' * len(numbers))})", list(numbers)).fetchall():
                self._tell(db, [row["user"]], f"{what} Your request {row['id']} ({self._what(row['kind'], json.loads(row['data']))}) is in it.", "#/queue")

    def run_status(self, number: int, status: str, note: str, reasons: dict[str, str] | None = None) -> None:
        """What became of the run; the person is told (reasons: why each failed capture failed, for the mail)."""
        with self._db() as db:
            if db.execute("UPDATE requests SET status = ?, changed = ?, unseen = 1 WHERE id = ? AND status != ?", (status, self.clock(), number, status)).rowcount:
                self._answered(db, number, {"accepted": "approved, not started"}.get(status, status), note, "", reasons)

    def withdraw_request(self, user: dict, request) -> None:
        with self._db() as db:
            if not db.execute("DELETE FROM requests WHERE id = ? AND user = ? AND status = 'new'", (request, user["id"])).rowcount:
                raise AccountError("no such open request")

    FINISHED = ("done", "partial", "failed", "rejected", "cancelled")

    def hide_requests(self, user: dict, ids, hide: bool = True, staff: bool = False) -> int:
        """Finished requests out of one's list (My requests), or for who answers them out of Processing requests (staff);
        hide=False brings them back. Nothing is deleted. How many changed."""
        if not isinstance(ids, list) or len(ids) > 5000 or not all(isinstance(i, int) and not isinstance(i, bool) for i in ids):
            raise AccountError("the requests: a list of their numbers")
        column = "hidden_staff" if staff else "hidden_own"
        n = 0
        with self._db() as db:
            for i in ids:
                row = db.execute("SELECT user, kind, status FROM requests WHERE id = ?", (i,)).fetchone()
                if row is None:
                    continue
                mine = row["user"] == user["id"]
                allowed = (user["role"] == "admin" or row["kind"] in user.get("approves", [])) if staff else mine
                if allowed and (not hide or row["status"] in self.FINISHED):
                    n += db.execute(f"UPDATE requests SET {column} = ? WHERE id = ?", (int(hide), i)).rowcount
        return n

    def delete_request(self, user: dict, request) -> None:
        """Who answers that kind of request (or an admin) takes it off the list (TODO 65): not while it is queued or running."""
        with self._db() as db:
            row = db.execute("SELECT kind, status FROM requests WHERE id = ?", (request,)).fetchone() if isinstance(request, int) and not isinstance(request, bool) else None
            if row is None or not (user["role"] == "admin" or row["kind"] in user.get("approves", [])):
                raise AccountError("no such request of those you answer")
            if row["status"] in ("queued", "running"):
                raise AccountError(f"it is {row['status']}: take it out of the queue or let it end first")
            db.execute("DELETE FROM requests WHERE id = ?", (request,))

    def set_request(self, request: int, status: str, note: str = "", by: str = "") -> None:
        if status not in STATUSES:
            raise AccountError("status: " + ", ".join(STATUSES))
        with self._db() as db:
            if not db.execute("UPDATE requests SET status = ?, note = ?, changed = ?, decided_by = ?, unseen = 1 WHERE id = ?", (status, note, self.clock(), by, request)).rowcount:
                raise AccountError(f"no request {request}")
            self._answered(db, request, status, note, by)

    def _answered(self, db, request: int, status: str, note: str, by: str, reasons: dict[str, str] | None = None) -> None:
        row = db.execute("SELECT user, kind, data FROM requests WHERE id = ?", (request,)).fetchone()
        data = json.loads(row["data"])
        text = f"Your request {request} ({self._what(row['kind'], data)}) {self._said(status, note, by)}"
        mailed = status in ("done", "partial", "failed") and data.get("notify") and self._ended_mail(db, row["user"], request, status, note, data, reasons)
        self._tell(db, [row["user"]], text, "#/queue" if status in ("queued", "running") else "#/basket?requests", mail=not mailed, sender=by)

        if status in ("failed", "partial"):                            # the admins too: something to look at
            admins = [r["id"] for r in db.execute("SELECT id FROM users WHERE enabled = 1 AND (role = 'admin' OR ' ' || permissions || ' ' LIKE '% admin %') AND id != ?", (row["user"],))]
            self._tell(db, admins, f"Request {request} {'failed' if status == 'failed' else 'ended partly'} ({self._what(row['kind'], json.loads(row['data']))})" + (f": {note}" if note else ""), self._answer_link(row['kind']), "failures")

    @staticmethod
    def _said(status: str, note: str, by: str) -> str:
        """What became of a request, as the end of a sentence about it, for its person's inbox."""
        by, note = f" by {by}" if by else "", note.strip().rstrip(".")
        if status == "approved, not started":                        # back from the queue or a run that did not start
            return f"is not being processed{': ' + note if note else ''}. It stays approved: you can start it again from My requests."
        said = {"approved": f"was approved{by}", "accepted": f"was approved{by}", "denied": f"was declined{by}", "rejected": f"was declined{by}",
                "queued": f"is in the processing queue{' (put there' + by + ')' if by else ''}: it starts when the jobs before it are done. The Processing queue page shows where it is",
                "running": "is being processed now", "done": "is done: its captures are processed", "failed": "failed",
                "partial": "ended partly: some of its captures were processed, the others not (My requests shows which; it can be started again for them)",
                "new": "is waiting for an approver", "cancelled": f"was cancelled{by}"}.get(status, f"is now {status}{by}")
        return said + (f". {note}." if note else ".")

    def _ended_mail(self, db, user: int, request: int, status: str, note: str, data: dict, reasons: dict[str, str] | None = None) -> bool:
        """The mail asked for with a processing request (notify): it has ended, with a link to each capture. Sent to the
        account's confirmed address, whatever its notice settings; False when there is none (the Inbox notice stays)."""
        settings = self._settings(db, user)
        if not (settings.get("email") and settings.get("email_verified")):
            return False
        names = [c.split(" ")[0] for c in data.get("captures", [])]
        shown = names[:LINKS_IN_MAIL]
        lines = [f"Your processing request {request} has {'ended' if status == 'done' else 'ended partly' if status == 'partial' else 'failed'}: {len(names)} capture{'s' if len(names) != 1 else ''}, "
                 f"{', '.join(data.get('methods', []))}." + (f"\n{note}" if note else ""),
                 "", "The request: " + self.link("#/basket?requests"), "", "The captures (their pages have the files to download):"]
        for n in shown:
            lines.append(f"  {n}: {self.link('#/captures/' + n)}")
            if reasons and reasons.get(n):
                lines.append(f"    not processed: {reasons[n]}")
        if len(names) > len(shown):
            lines.append(f"  and {len(names) - len(shown)} more: see the request")
        lines += ["", "You get this mail because you asked for it with the request."]
        self._mail(db, settings["email"], "request ended", f"HYPSO Data Portal: request {request} {status if status in ('done', 'partial') else 'failed'}", self._letter("\n".join(lines)), user)
        return True

    def delete_order(self, user: dict, order) -> None:
        with self._db() as db:
            if not db.execute("DELETE FROM orders WHERE id = ? AND user = ?", (order, user["id"])).rowcount:
                raise AccountError("no such order")


#: Where the pixels' coordinates come from (hypso-workflow processing.georeferencing): indirect when the capture server has it,
#: else direct (auto); indirect only (fails without it, retry later); always direct. The library's default (hypso-workflow
#: DEFAULT_GEOREFERENCING, in its schema options) decides which kind of files has plain names; the other is labelled.
#: both: the default, then the other kind beside it (once only when the capture server has no indirect coordinates).
GEOREFERENCING = ("auto", "indirect", "direct", "both")


def check_request(kind, data, known=None) -> dict:
    """The request, cleaned; AccountError when something is missing or wrong. known(satellite, name): is there such a capture?"""
    if not isinstance(data, dict):
        raise AccountError("not a request")
    text = lambda k, n: data[k].strip() if isinstance(data.get(k), str) and len(data[k]) <= n else None  # noqa: E731
    day = lambda k: data.get(k) if isinstance(data.get(k), str) and DAY.fullmatch(data[k]) else None  # noqa: E731
    reason = text("reason", 2000)
    if not reason:
        raise AccountError("please say what it is for (at most 2000 characters)")
    if kind == "processing":
        captures, methods = data.get("captures"), data.get("methods")
        if not isinstance(captures, list) or not 1 <= len(captures) <= 500 or not all(isinstance(c, str) and CAPTURE.fullmatch(c) for c in captures):
            raise AccountError("choose 1 to 500 captures")
        missing = [c for c in captures if known and not known(*reversed(c.split(" ")))]
        if missing:
            raise AccountError(f"not on the servers: {', '.join(missing[:5])}")
        allowed = METHODS + EXTRA_METHODS + SETUP_METHODS   # who may use which: methods_for, checked by the server (Portal.with_setup)
        if not isinstance(methods, list) or not methods or any(m not in allowed for m in methods):
            raise AccountError("choose atmospheric correction methods: " + ", ".join(allowed))
        out = {"captures": sorted(set(captures)), "methods": sorted(set(methods)), "mask": bool(data.get("mask", True)), "reason": reason}
        # the processing setup (portal.web.setup): a profile of its own (YAML, checked by the server with hypso-workflow) or
        # a profile's name; and the queue's priority (urgent: checked against the person by the server)
        setup, profile, priority = data.get("setup"), data.get("profile"), data.get("priority", "normal")
        if setup is not None and (not isinstance(setup, str) or not setup.strip() or len(setup) > 20000):
            raise AccountError("the processing setup: YAML text of at most 20000 characters")
        if profile is not None and (not isinstance(profile, str) or not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,39}", profile)):
            raise AccountError("no such profile")
        if setup is not None and profile is not None:
            raise AccountError("a processing setup or a profile, not both")
        if priority not in ("low", "normal", "high", "urgent"):
            raise AccountError("priority: low, normal, high or urgent")
        up_to = data.get("up_to") or "L2"                 # how far: L2 (the methods too) or L1C only (hypso-workflow processing.up_to)
        if up_to not in ("L2", "L1C"):
            raise AccountError("process up to: L2 or L1C")
        georef = data.get("georeferencing")              # hypso-workflow processing.georeferencing as chosen; none: the library's default
        if georef is not None and georef not in GEOREFERENCING:
            raise AccountError("georeferencing: " + ", ".join(GEOREFERENCING))
        return {**out, **({"up_to": up_to} if up_to != "L2" else {}), **({"georeferencing": georef} if georef is not None else {}), **({"setup": setup} if setup is not None else {}), **({"profile": profile} if profile is not None else {}),
                **({"priority": priority} if priority != "normal" else {}), **({"notify": True} if data.get("notify") else {}), **({"pages": True} if data.get("pages") else {})}
    if kind == "target":
        name, lat, lon = text("name", 80), data.get("lat"), data.get("lon")
        number = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and v == v  # noqa: E731
        if not name or not number(lat) or not number(lon) or not -90 <= lat <= 90 or not -180 <= lon <= 180:
            raise AccountError("a target needs a name, a latitude and a longitude")
        start, end = day("from"), day("to")
        if not start or not end or end < start:
            raise AccountError("the dates must be from a first to a last day")
        satellite = data.get("satellite") if data.get("satellite") in ("HYPSO-1", "HYPSO-2") else "any"
        times, cloud = data.get("times"), data.get("cloud")
        if not number(times) or not 1 <= times <= 100 or not number(cloud) or not 0 <= cloud <= 100:
            raise AccountError("captures: 1 to 100; cloud: 0 to 100 percent")
        return {"name": name, "lat": round(lat, 5), "lon": round(lon, 5), "from": start, "to": end, "satellite": satellite,
                "times": int(times), "cloud": int(cloud), "reason": reason}
    raise AccountError("no such request")


class _Closing(sqlite3.Connection):
    """`with` commits (or rolls back) and closes."""

    def __exit__(self, *args):
        try:
            return super().__exit__(*args)
        finally:
            self.close()


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--accounts", default=str(config.accounts()))
    parser.add_argument("--site", default="http://localhost:8123", help="address of the portal, for the links")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("invite", help="new account: prints the one-time link")
    p.add_argument("name")
    p.add_argument("--permissions", nargs="+", default=list(NEW_PERMISSIONS), metavar="PERM", help="what the account may do; admin for an admin. PERM: " + ", ".join(PERMISSIONS))
    sub.add_parser("list")
    for c in ("disable", "enable", "reset"):
        sub.add_parser(c).add_argument("name")
    p = sub.add_parser("permissions", help="show, or set: permissions NAME [PERM ...] sets them all, +PERM or -PERM changes one; "
                                          "PERM: " + ", ".join(PERMISSIONS))
    p.add_argument("name")
    p.add_argument("changes", nargs="*", metavar="PERM")
    p = sub.add_parser("approver", help="who decides on requests: approver NAME [processing] [target]; none takes it away")
    p.add_argument("name")
    p.add_argument("kinds", nargs="*", choices=KINDS)
    sub.add_parser("requests", help="all requests")
    sub.add_parser("mails", help="the newest mails: sent, saved as files (no mail server set), waiting, failed or dropped")
    p = sub.add_parser("decide", help="set a request's status")
    p.add_argument("id", type=int)
    p.add_argument("status", choices=STATUSES)
    p.add_argument("note", nargs="?", default="")
    p = sub.add_parser("keys", help="API keys (never their secrets): all, or one account's")
    p.add_argument("name", nargs="?")
    p = sub.add_parser("key", help="a new API key for an existing account: printed once, never kept")
    p.add_argument("name")
    p.add_argument("--label", default="", help="what the key is for (a script, a person, a machine)")
    p.add_argument("--days", type=int, help="valid for so many days (default: the setting api_key_days; 0: never ends)")
    p = sub.add_parser("key-account", help="a new account with API keys only (no password, no e-mail) and its first key")
    p.add_argument("name")
    p.add_argument("--permissions", nargs="+", default=list(NEW_PERMISSIONS), metavar="PERM", help="what the account may do (not admin). PERM: " + ", ".join(ASKABLE))
    p.add_argument("--label", default="")
    p.add_argument("--days", type=int)
    p = sub.add_parser("revoke-key", help="end an API key at once")
    p.add_argument("id", help="the key's id: the 12 characters after hyp_")
    p = sub.add_parser("rotate-key", help="a new key for the same account; the old one works OVERLAP more days")
    p.add_argument("id")
    p.add_argument("--overlap", type=int, default=API_OVERLAP_DAYS, help=f"days the old key still works (default {API_OVERLAP_DAYS}; 0: ends now)")
    args = parser.parse_args(argv)
    accounts = Accounts(args.accounts)
    try:
        if args.command in ("invite", "reset"):
            known = args.name.strip().lower() in [u["name"].lower() for u in accounts.users()]
            if known != (args.command == "reset"):
                raise AccountError("this account exists: use reset" if known else f"no account {args.name}")
            token = accounts.invite(args.name, getattr(args, "permissions", None) or list(NEW_PERMISSIONS))
            print(f"Give this link to {args.name}; it works once, for {INVITE_DAYS} days:\n{args.site}/#/join/{token}")
        elif args.command == "list":
            for u in accounts.users():
                print(f"{u['name']:20} {u['role']:10} {'enabled' if u['enabled'] else 'DISABLED':9} {'joined' if u['joined'] else 'invited':8} {' '.join(u['permissions'])}")
        elif args.command == "permissions":
            given, changes = accounts.permissions(args.name), args.changes
            if changes:
                if all(c[:1] in "+-" for c in changes):
                    for c in changes:
                        given = given | {c[1:]} if c[0] == "+" else given - {c[1:]}
                elif any(c[:1] in "+-" for c in changes):
                    raise AccountError("either the whole set, or only +PERM and -PERM")
                else:
                    given = set(changes)
                accounts.set_permissions(args.name, sorted(given))
                given = accounts.permissions(args.name)
            print(f"{args.name}: {role_of(given)}: {' '.join(sorted(given, key=list(PERMISSIONS).index))}")
        elif args.command == "approver":
            accounts.set_approver(args.name, args.kinds)
        elif args.command == "requests":
            for r in accounts.requests():
                print(f"{r['id']:4} {time.strftime('%Y-%m-%d', time.gmtime(r['created']))} {r['user']:12} {r['kind']:10} {r['status']:9} {json.dumps(r['data'], ensure_ascii=False)}")
        elif args.command == "mails":
            for m in accounts.mails():
                print(f"{m['id']:5} {time.strftime('%Y-%m-%d %H:%M', time.localtime(m['time']))} {m['state']:8} {m['kind']:7} {m['address']:32} {m['subject']}{'  (' + m['error'] + ')' if m['error'] else ''}")
        elif args.command == "decide":
            accounts.set_request(args.id, args.status, args.note)
        elif args.command == "keys":
            day = lambda t: time.strftime("%Y-%m-%d", time.gmtime(t)) if t else "-"   # noqa: E731
            print(f"{'id':12} {'account':20} {'state':8} {'made':10} {'ends':10} {'last used':10} label")
            for k in accounts.api_keys(args.name):
                print(f"{k['id']:12} {k['user']:20} {k['state']:8} {day(k['created']):10} {day(k['expires']) if k['expires'] else 'never':10} {day(k['last_used']):10} {k['label']}")
        elif args.command in ("key", "key-account", "rotate-key"):
            if args.command == "key":
                key, info = accounts.make_key(args.name, args.label, args.days, by="(server)")
            elif args.command == "key-account":
                key, info = accounts.key_account(args.name, args.permissions, args.label, args.days, by="(server)")
            else:
                key, info = accounts.rotate_key(args.id, by="(server)", overlap_days=args.overlap)
            ends = time.strftime("%Y-%m-%d", time.gmtime(info["expires"])) if info["expires"] else "never"
            print(f"API key of {info['user']} (id {info['id']}, valid until {ends}). It is shown only now: give it to its holder over a safe channel.\n{key}")
        elif args.command == "revoke-key":
            accounts.revoke_key(args.id, by="(server)")
            print(f"key {args.id} revoked")
        else:
            accounts.change(args.name, enabled=int(args.command == "enable"))
    except AccountError as error:
        print(error)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
