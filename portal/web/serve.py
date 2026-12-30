"""Serve the website: ``python -m portal.serve --catalog ~/HYPSO/catalog``.

Routes: ``/`` the site; ``/catalog/<file>.json`` the catalog's JSON; ``/files/YYYY/YYYY_MM/<capture>/<file>`` a file that
the catalog lists for that capture (the year and month folders of the library, portal.common.paths.shard; the view-only copy
has the same); ``/reports/YYYY/YYYY_MM/<capture>/<file>`` its analysis (``page.json`` and figures, made by
``python -m portal.reports``); ``/reports/available.json`` which captures have a report;
``/swaths/YYYY/YYYY_MM/<capture>/<product>.webp`` their RGBs as recorded (``portal.swaths``). The older addresses still
work, ``/files/<capture>/<file>`` and ``/files/<dataset>/<capture>/<file>`` (download scripts and links made before): a
capture has one folder whichever dataset lists it. Nothing else on
the disk can be reached: the file's place comes from the catalog, never from the address. Only this machine can connect unless ``--host`` says otherwise.

The server starts nothing itself: rescans and requests go to the worker (``python -m portal.worker``, see portal.common.outbox),
which also does the background work (following requests, watched places, clean-up).

Accounts (``portal.accounts``): ``/api/...``. Looking needs no account unless ``--require-login``. Another ``--host`` than this
machine needs ``--behind-https``: passwords and sessions must not cross a network in the clear.

A Starlette application under uvicorn: ``GETS`` lists the pages of the API (one function each), ``files`` answers every other
address (the site, catalog, reports, files), ``ACTIONS`` the POST actions. A ``Handler`` is one request: who asks, and the
answers; what all requests share (catalog, accounts, the queue) is the ``Portal``. The route functions are plain functions:
Starlette runs them in its worker threads, as the accounts database and the files are read with blocking calls.
"""
from __future__ import annotations

import argparse
import gzip
import json
import mimetypes
import os
import re
import socket
import sqlite3
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from http.cookies import CookieError, SimpleCookie
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import parse_qs, quote, unquote, urlsplit
from urllib.request import Request as UrlRequest, urlopen

import anyio
import uvicorn
from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.requests import Request
from starlette.responses import Response
from starlette.routing import Route

from portal.web.accounts import ASKABLE, CAPTURE, METHODS, PERMISSIONS, methods_for, AccountError, Accounts, GEOREFERENCING, check_request, level
from portal.web.own_places import OwnPlaces
from portal.web import api_v1
from portal.web.hides import Hides
from portal.web.ratings import Ratings
from portal.web.featured import Featured, may_feature
from portal.web.popular import Popular
from portal.web.usage import KINDS, SETTINGS, OverAllocation, Usage
from portal.common import config, mail, outbox, security
from portal.common.servers import SERVERS
from portal.common import failures
from portal.web import logs
from portal.web.admin import Jobs, system
from portal.common.previews import preview
from portal.common.catalog import catalog_datasets, footprints, load_json
from portal.common.paths import MARKER, capture_files, report_dir, shard
from portal.web.reprocess import GEOREF as REPROCESS_GEOREF, LEVELS, Reprocess
from portal.web.runs import Runs
from portal.web.setup import check_priority

SITE = config.CODE / "site"
SEES_QUEUE = {"request", "process", "process_now", "start_processing", "approve_processing", "admin"}    # who sees the Processing queue page
STAFF = {"queue", "start_processing", "approve_processing"}                                               # who sees all processing requests
MAX_POST = 1 << 20                                                    # the largest body of an action
THREADS = 100                                                         # requests answered at once (the route functions run in threads)


def site_version() -> str:
    """When the page's own files last changed: an open page that sees another value offers to reload (a single page never
    loads its script and styles again by itself)."""
    try:
        return str(max(int(p.stat().st_mtime) for p in [*(SITE / f for f in ("index.html", "app.js", "style.css", "theme.js")), *(SITE / "js").glob("*.js")]))
    except OSError:
        return ""
CATALOG_FILES = ("captures.json", "datasets.json", "footprints.json")
REPORT_FILE = re.compile(r"[a-z_]+\.json")
VALIDATION_FILE = re.compile(r"[A-Za-z0-9_-][A-Za-z0-9_.-]{2,119}\.(json|csv)")   # reports/validation/<capture>.json, .matchups.csv, .spectra.csv (TODO 174)
VALIDATION_TABLES = ("matchups.csv", "spectra.csv", "matchups.parquet", "spectra.parquet")   # reports/validation/tables/: the whole table
HYPER_FILE = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,150}\.(png|pdf|txt|csv)")     # .../hypernets/hyperspectral/figures[/matchups]/<file>
ANALYSIS_FILE = re.compile(r"[a-z0-9_]{1,80}\.(png|pdf|txt|csv|tex)")              # reports/validation/report/<network>/<figures|tables>/<file>
NETWORKS = ("aeronet_oc", "hypernets")
HYPSO_FOLDERS = ("hypso1",)            # reports/validation/<folder>/: another HYPSO satellite's validation (the validation builder, HYPSO_SATELLITES)
OPEN = ("index.html", "app.js", "theme.js", "style.css", "icon.svg")            # without signing in: the page itself, and vendor/ and js/
OPEN_FOLDERS = ("vendor", "js")
mimetypes.add_type("image/webp", ".webp")


def without_hidden(name: str, value, hidden: set, gone: set):
    """A catalog or report JSON as someone sees it who may not see the hidden datasets: they and the captures only in
    them left out, the hidden datasets taken off the other captures."""
    if name == "datasets.json":
        return {**value, "datasets": [d for d in value["datasets"] if d["name"] not in hidden]}
    if name == "captures.json":
        out = []
        for c in value["captures"]:
            if c["name"] in gone:
                continue
            kept = [d for d in c.get("datasets", []) if d["dataset"] not in hidden]
            out.append({**c, "datasets": kept} if len(kept) != len(c.get("datasets", [])) else c)
        return {**value, "captures": out}
    if name == "footprints.json":
        return {**value, "features": [f for f in value["features"]
                                      if ((f.get("properties") or {}).get("name") or f.get("id")) not in gone]}
    if name == "available.json":
        return [x for x in value if x.split("/")[-1] not in gone]
    if isinstance(value, dict) and isinstance(value.get("captures"), dict):        # facts, places, renders, swaths, ...
        return {**value, "captures": {k: v for k, v in value["captures"].items() if k not in gone}}
    return value


def dataset_of(catalog: Path, capture: str) -> str | None:
    """A dataset that lists this capture (the first by name), None for a name that is not a capture. Each capture has one
    folder whichever dataset lists it, so any of them leads to the same files."""
    try:
        with sqlite3.connect(f"file:{catalog / 'catalog.sqlite'}?mode=ro", uri=True) as db:
            row = db.execute("SELECT min(dataset) FROM dataset_captures WHERE capture = ?", (capture,)).fetchone()
        db.close()
    except sqlite3.Error:
        return None
    return row[0] if row else None


def by_capture(catalog: Path, parts: list) -> list:
    """``files|reports|swaths/YYYY/YYYY_MM/<capture>/...`` (the library's year and month, as the site asks) or
    ``.../<capture>/...``, as ``.../<dataset>/<capture>/...``; the older address with the dataset (download scripts and
    links made before) is kept as it is."""
    if parts[:1] not in (["files"], ["reports"], ["swaths"]):
        return parts
    for n in (2, 1):                                                   # YYYY/YYYY_MM/ or undated/ before the capture
        if len(parts) >= 2 + n and shard(parts[1 + n]) == tuple(parts[1:1 + n]):
            parts = [parts[0], *parts[1 + n:]]
            break
    if len(parts) >= 3 and (dataset := dataset_of(catalog, parts[1])):
        return [parts[0], dataset, *parts[1:]]
    return parts


def find_file(catalog: Path, dataset: str, capture: str, name: str) -> Path | None:
    """Where a listed file is; None when the catalog does not list it for this dataset's capture."""
    with sqlite3.connect(f"file:{catalog / 'catalog.sqlite'}?mode=ro", uri=True) as db:
        row = db.execute("SELECT p.folder FROM products p JOIN dataset_captures d ON d.folder = p.folder "
                         "WHERE d.dataset = ? AND d.capture = ? AND p.file = ?", (dataset, capture, name)).fetchone()
    db.close()
    if row is None:
        return None
    path = Path(row[0]) / name
    return path if path.is_file() else None


def find_report(catalog: Path, reports: Path, dataset: str, capture: str, name: str) -> Path | None:
    """A file of the analysis of a catalogued capture."""
    db = sqlite3.connect(f"file:{catalog / 'catalog.sqlite'}?mode=ro", uri=True)
    row = db.execute("SELECT folder FROM dataset_captures WHERE dataset = ? AND capture = ?", (dataset, capture)).fetchone()
    db.close()
    base = row and report_dir(reports, row[0], capture)
    if not base:
        return None
    path = (base / name).resolve()
    return path if path.is_relative_to(base.resolve()) and path.is_file() else None


def available_reports(catalog: Path, reports: Path) -> list[str]:
    """Every catalogued capture that has a report (its name; the site reads them at reports/<capture>/)."""
    db = sqlite3.connect(f"file:{catalog / 'catalog.sqlite'}?mode=ro", uri=True)
    rows = db.execute("SELECT dataset, capture, folder FROM dataset_captures ORDER BY dataset, capture").fetchall()
    db.close()
    made = {p.parent for p in capture_files(reports, "*", MARKER)}   # library/YYYY/YYYY_MM/capture, or flat (before the move)
    return sorted({c for d, c, folder in rows if report_dir(reports, folder, c) in made})


def known_captures(reports: Path):
    """known(satellite, name) from the list of portal.server_captures; None without a list (nothing is checked then)."""
    try:
        lists = {k: set(v) for k, v in json.loads((reports / "server_captures.json").read_text())["captures"].items()}
    except (OSError, ValueError, KeyError):
        return None
    return lambda satellite, name: name in lists.get(satellite, ())


#: permissions that may process captures again (processed here before, or with a failed step) without a person deciding
AGAIN = ("reprocess", "queue", "admin")

class Portal:
    """What all requests share: the folders, the accounts and the other databases, the processing's queue and runs."""

    def __init__(self, catalog: Path, reports: Path, accounts: Path, require_login: bool = False, secure: bool = False, tree: Path | None = None,
                 visitors: str = "order", email_signin=(), proxy_files: bool = False):
        self.catalog, self.reports = Path(catalog).expanduser(), Path(reports or config.reports()).expanduser()
        self.root = self.reports.parent
        tree = tree or config.tree()
        people = Accounts(Path(accounts or config.accounts()).expanduser())
        self.accounts, self.usage = people, Usage(people)
        self.jobs = Jobs(tree, self.catalog, self.reports, self.root / "logs/portal")
        self.jobs.setting = people.option                                   # how often and how fast the capture servers are asked
        self.runs = Runs(tree, self.root, people, self.usage)
        self.reprocess = Reprocess(tree, self.root, self.runs.queue_control)
        self.places, self.ratings, self.hides, self.featured, self.popular = OwnPlaces(people), Ratings(people), Hides(people), Featured(people), Popular(people)
        people.signin_domains = tuple(d.strip().lower().lstrip("@") for d in email_signin if d.strip())
        self.require_login, self.secure, self.visitors = require_login, secure, visitors
        self.proxy_files = proxy_files                                      # behind Caddy: checked files are sent by it (X-Accel-Redirect)
        self.inner = inner_folders(self.catalog, self.reports)              # (name, folder) that Caddy serves under /_internal/<name>/


class Handler:
    """One request: who asks (session cookie, download key), and the answers (JSON, files). The portal's shared objects are
    read as its own attributes (``self.accounts`` is the portal's)."""

    def __init__(self, portal: Portal, request: Request):
        self.portal, self.request, self.headers = portal, request, request.headers
        self.body = request.method != "HEAD"                                # HEAD: the headers of the answer, no body
        self.client_address = (request.client.host, request.client.port) if request.client else ("", 0)
        raw = request.scope.get("raw_path")                                 # split before decoding: %2F stays inside a part
        self.path = raw.decode("latin-1").split("?", 1)[0] if raw else request.url.path
        self.query = request.url.query
        self.parts = [unquote(p) for p in self.path.split("/") if p]
        self._user = ...
        self.key_problem = None                                             # (status, reason) of an API key that was sent and refused

    def __getattr__(self, name):
        if name == "portal":                                                # not set (a test's Handler.__new__)
            raise AttributeError(name)
        return getattr(self.portal, name)

    # ---- answers
    def answer(self, data: bytes, status: int = 200, headers: dict | None = None) -> Response:
        """Bytes as the answer, with their length also when HEAD sends none of them."""
        r = Response(data if self.body else b"", status, headers=headers)
        if status not in (204, 304) and status >= 200:
            r.headers["content-length"] = str(len(data))
        return r

    def send_json(self, value, status: int = 200, cookie: str | None = None) -> Response:
        data = json.dumps(value).encode()
        headers = {"Content-Type": "application/json", "Vary": "Accept-Encoding", "Cache-Control": "no-cache"}
        if cookie:
            headers["Set-Cookie"] = cookie
        if len(data) >= 2048 and self.gzip_ok():                   # the larger answers (decide, logs, available reports)
            data = gzip.compress(data, 5)
            headers["Content-Encoding"] = "gzip"
        return self.answer(data, status, headers)

    def send_error(self, status: int) -> Response:
        return self.answer(f"{status}\n".encode(), status, {"Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache"})

    def sign_in_first(self) -> Response:
        return self.send_json({"error": "sign in first"}, 401)

    def send_download(self, filename: str, text: str) -> Response:
        return self.answer(text.encode(), 200, {"Content-Type": "text/plain; charset=utf-8", "Content-Disposition": f'attachment; filename="{filename}"',
                                                "Cache-Control": "no-store"})

    def gzip_ok(self) -> bool:
        return "gzip" in self.headers.get("Accept-Encoding", "").lower()

    def send_cached(self, path: Path, parts: list) -> Response:
        """A file that is not a metered download: with an ETag (an unchanged file costs a 304), and gzip-compressed for text
        (JSON, scripts, styles, pages) when the browser takes it; the compressed copy is kept until the file changes."""
        st = path.stat()
        zipped = path.suffix in COMPRESS and st.st_size >= 1024 and self.gzip_ok()
        tag = f'"{st.st_mtime_ns:x}-{st.st_size:x}{"-gz" if zipped else ""}"'
        cache = cache_for(path, parts)
        if tag in [x.strip() for x in self.headers.get("If-None-Match", "").split(",")]:
            return Response(None, 304, headers={"ETag": tag, "Cache-Control": cache, "Vary": "Accept-Encoding"})
        headers = {"Content-Type": mimetypes.guess_type(path.name)[0] or "application/octet-stream", "Vary": "Accept-Encoding", "ETag": tag, "Cache-Control": cache}
        if zipped:
            return self.answer(gzipped(path, st), 200, {**headers, "Content-Encoding": "gzip"})
        return FilePart(path, 0, st.st_size, 200, headers, self.body)

    def inner_url(self, path: Path) -> str | None:
        """Where Caddy finds this file, under /_internal/<folder's name>/: only in the folders it was told of (never the
        accounts); None for any other file, which this server then sends itself."""
        for p in (path, path.resolve()):
            for name, folder in self.inner:
                for f in (folder, folder.resolve()):
                    if p.is_relative_to(f) and ".." not in p.relative_to(f).parts:
                        return f"/_internal/{name}/" + quote(p.relative_to(f).as_posix())
        return None

    def hand_over(self, inner: str, path: Path, parts: list, metered: bool, payer, size: int) -> Response:
        """Checked here, sent by Caddy (its file server: ranges, ETag, 304, gzip for text). A metered download is checked
        against the quota and charged now, for the bytes asked for (the whole file, or the range): Caddy cannot say how many
        went out, so a download that breaks off counts in full."""
        span = byte_range(self.headers.get("Range", ""), size)
        if metered and self.body and span is not None:
            start, end, _ = span
            try:
                self.usage.check_download(payer, end - start + 1)
            except AccountError as error:
                return self.send_json({"error": str(error)}, 402)
            try:
                self.usage.charge_download(payer["name"] if payer else "(visitor)", "/".join(parts[1:]), parts[2], end - start + 1)
            except sqlite3.Error as error:
                print(f"usage: {error}", file=sys.stderr)
        headers = {"X-Accel-Redirect": inner, "Cache-Control": cache_for(path, parts), "Content-Length": "0"}
        if path.suffix == ".nc":
            headers["Content-Disposition"] = f'attachment; filename="{path.name}"'
        return Response(b"", 200, headers=headers)

    # ---- accounts
    def token(self) -> str | None:
        try:
            morsel = SimpleCookie(self.headers.get("Cookie", "")).get("session")
        except CookieError:
            return None
        return morsel.value if morsel else None

    def api_key(self) -> str | None:
        """An API key sent with the request (docs/API_KEYS.md): Authorization: Bearer hyp_..., or X-API-Key."""
        auth = self.headers.get("Authorization", "")
        if auth[:7].lower() == "bearer ":
            return auth[7:].strip()[:200] or None
        return (self.headers.get("X-API-Key") or "").strip()[:200] or None

    def user(self):
        """The person asking: by the website's session, else by an API key (which stands for its account)."""
        if self._user is ...:                                               # once per request
            self._user = self.accounts.user(self.token())
            if self._user is None and (key := self.api_key()):
                try:
                    self._user = self.accounts.api_user(key, self.address())
                    if self._user is None:
                        self.key_problem = (401, "this API key is not valid (wrong, expired, revoked, or API keys are switched off)")
                except AccountError as error:
                    self.key_problem = (429, str(error))
        return self._user

    def key_opens(self, parts) -> bool:
        """A script's download key, in a header, for a file of one of its captures."""
        return len(parts) >= 4 and parts[0] == "files" and self.accounts.key_opens(self.headers.get("X-Download-Key"), parts[2])

    def may(self, user) -> str:
        return level(user["permissions"]) if user else self.visitors

    def cookie(self, token: str | None) -> str:
        age = 30 * 86400 if token else 0
        return f"session={token or ''}; Path=/; Max-Age={age}; HttpOnly; SameSite=Strict" + ("; Secure" if self.secure else "")

    def mail_state(self, admin: dict) -> dict:
        """For Management, Status: whether mail is sent, through which server, as whom, the admin's own address, the newest mails."""
        try:
            s = mail.settings()
        except mail.MailError as error:
            return {"on": False, "problem": str(error), "recent": self.accounts.mails(100)}
        return {"on": mail.configured(s), "host": s.get("HYPSO_MAIL_HOST", ""), "sender": s.get("HYPSO_MAIL_FROM", ""), "reply_to": s.get("HYPSO_MAIL_REPLY_TO", ""),
                "site": mail.site_url(s), "mine": self.accounts.profile(admin).get("settings", {}).get("email", ""), "recent": self.accounts.mails(100)}

    def mail_sent(self) -> bool:
        try:
            return mail.configured()
        except mail.MailError:
            return False

    def address(self) -> str:
        """The visitor's address, for the limits on sign-in and account requests. Behind the proxy (--behind-https) the
        connection comes from the proxy: then the last entry of X-Forwarded-For, the one the proxy added (earlier entries
        come from the visitor and prove nothing). Empty when unknown: then only the per-name limit applies."""
        if not (self.secure or self.proxy_files):
            return self.client_address[0]
        return self.headers.get("X-Forwarded-For", "").split(",")[-1].strip()[:64]

    def record(self, action: str, user, data: dict) -> None:
        """What was done, for the log: names and numbers, never what was written."""
        n = lambda k: len(data[k]) if isinstance(data.get(k), list) else 0  # noqa: E731
        what = {"login": ("sign in", ""), "failed sign-in": ("failed sign-in", ""), "join": ("password set by invitation", ""), "logout": ("sign out", "everywhere" if data.get("everywhere") else ""),
                "password": ("password changed", ""), "orders": ("order saved", f"{n('items')} captures"), "orders/place": ("order taken out", f"{n('items')} captures"), "orders/delete": ("order deleted", ""),
                "requests": ("request made", str(data.get("kind"))), "requests/withdraw": ("request withdrawn", str(data.get("id"))), "requests/delete": ("request removed", str(data.get("id"))),
                "process": ("processing started directly", f"{len(data['data']['captures']) if isinstance(data.get('data'), dict) and isinstance(data['data'].get('captures'), list) else 0} captures"), "ask_account": ("account or role requested", ""),
                "sets/add": ("dataset made", f"{n('captures')} captures"), "sets/change": ("dataset changed", str(data.get("id"))), "sets/items": ("dataset changed", f"{data.get('id')}: {n('add')} added, {n('remove')} removed"),
                "sets/share": ("dataset no longer shared" if data.get("off") else "dataset shared", f"{data.get('id')} with {data.get('user')}"), "sets/delete": ("dataset deleted", str(data.get("id"))),
                "profile": ("profile changed", ""), "settings": ("settings changed", "")}.get(action)
        if what:
            name = data["name"].strip()[:32] if action == "login" else user["name"] if user else "(visitor)"
            try:
                self.accounts.act(name, *what)
            except sqlite3.Error as error:                             # the action itself is done
                print(f"log: {error}", file=sys.stderr)

    # ---- the queue and processing requests
    def job_files(self, where: str, name: str) -> str:
        """A job of the queue (waiting, done or cleared): its file, the workflow.yaml it runs (lines that look like
        credentials left out), and for a processing request its setup and captures."""
        from portal.web.admin import SECRETISH
        folder = {"waiting": "", "done": "done", "cleared": "cleared", "forgotten": "forgotten/done"}.get(where)
        if folder is None or not re.fullmatch(r"[0-9A-Za-z_.-]{1,200}\.job", name):
            raise AccountError("no such job")
        job = self.root / "queue" / folder / name
        if not job.is_file():
            raise AccountError("no such job")
        out = [f"# {name} ({where})", "", "## job file (dataset or request, captures limit, pace)", job.read_text(errors="replace").rstrip()]
        dataset = (job.read_text(errors="replace").splitlines() or [""])[0].strip()
        m = re.fullmatch(r"request-(\d+)", dataset)
        if m:
            wf, folder = self.root / "requests" / m[1] / "workflow.yaml", self.root / "requests" / m[1]
        elif re.fullmatch(r"[\w.-]{1,100}", dataset):
            wf, folder = self.runs.tree / "datasets" / dataset / "workflow.yaml", None
        else:
            wf, folder = None, None
        if wf and wf.is_file():
            out += ["", f"## {wf.name}", "\n".join(line for line in wf.read_text(errors="replace").splitlines() if not SECRETISH.search(line))]
        if folder is not None:
            for extra in sorted(folder.glob("request-*.yaml")) + [folder / "captures.txt"]:
                if extra.is_file():
                    out += ["", f"## {extra.name}", "\n".join(line for line in extra.read_text(errors="replace").splitlines() if not SECRETISH.search(line))]
        return "\n".join(out) + "\n"

    def queue_public(self, user: dict) -> dict:
        """The queue for who may submit processing but not manage the queue: its state and the order of the waiting jobs;
        one's own requests in full, the others' without who or which captures. Nothing of done jobs, logs or datasets' runs."""
        full = self.queue_view()
        jobs = []
        for j in full["jobs"]:
            if j.get("asked_by") == user["name"]:
                jobs.append({**j, "mine": True, "workflow": "", "last_run": None})
            else:
                jobs.append({k: j.get(k) for k in ("file", "dataset", "priority", "added", "limit", "pace", "captures", "run_state")}
                            | {"dataset": "a request of another person" if j.get("request") else j.get("dataset"), "captures": len(j.get("captures_list") or []) or j.get("captures"),
                               "captures_list": [], "asked_by": "", "queued_by": "", "mine": False})
        return {"jobs": jobs, "queue_running": full.get("queue_running"), "queue_paused": bool(full.get("queue_paused")), "queue_current": full.get("queue_current"), "queue_stopping": bool(full.get("queue_stopping")),
                "done": [], "cleared": [], "log": [], "runs": [], "manage": False}

    def queue_view(self) -> dict:
        """The queue (queue_info) with, for each job of a processing request: who asked, who put it in the queue and when,
        its captures and setup; the datasets' jobs were added on the command line (queue.sh add)."""
        info = system(self.root, self.catalog, self.reports)          # the queue (queue_info) and the datasets' runs
        info["runs_cleared"] = self.accounts.runs_cleared()
        requests = {r["id"]: r for r in self.accounts.requests()}
        for j in info["jobs"] + info["done"] + info["cleared"]:
            m = re.fullmatch(r"request-(\d+)", j.get("dataset") or "")
            r = requests.get(int(m[1])) if m else None
            if r:
                who, when = self.runs.started_by(r["id"])
                d = r.get("data") or {}
                j.update({"request": r["id"], "asked_by": r["user"], "queued_by": who or r.get("decided_by") or "", "queued": when,
                          "captures_list": list(d.get("captures") or []), "setup": d.get("profile") or ("own setup" if d.get("setup") else "standard"),
                          "request_status": r["status"], "run_state": self.runs.state(r["id"])})
            else:
                j.update({"asked_by": "", "queued_by": "command line (queue.sh add)" if not m else "", "captures_list": []})
        return info

    def start_request(self, user: dict, number, mode: str, over: bool = False) -> None:
        """over: who approves starts it although it is over its person's allocation (they were asked); never one's own."""
        if mode not in ("now", "queue"):
            raise AccountError("start: now or queue")
        if mode == "now" and not {"process_now", "start_processing"} & set(user["permissions"]):
            raise AccountError("starting at once needs the permission process_now: queue it instead")
        request, before = self.accounts.claim_start(user, number, mode)
        units, captures = self.runs.units(request)
        asker, forced = self.accounts.person(request["user"]), False
        try:
            if request.get("direct") and request["user"] == user["name"]:      # one's own direct processing, again
                self.check_again(user, request["data"])
            if asker is not None:
                try:
                    self.usage.check_process(asker, units)
                except OverAllocation:
                    if not over or asker["name"] == user["name"]:
                        raise
                    forced = True
            self.runs.start(request, mode, user["name"])
        except Exception:
            self.accounts.unclaim(number, before)
            raise
        self.usage.charge_process(request["user"], units, captures, f"request {request['id']}", user["name"])
        self.accounts.note(user["name"], f"start {mode}" + (" over the allocation" if forced else ""), str(number))

    def with_setup(self, user: dict, data, before: dict | None = None):
        """A processing request's setup checked (hypso-workflow): its methods and masking taken from it, the priority allowed
        to this person (urgent: kept when it was urgent before), and no capture asked for that has all its results already."""
        if not isinstance(data, dict):
            return data
        setup = self.runs.setup
        out = dict(data)
        if (before or {}).get("data", {}).get("priority") != "urgent" or out.get("priority") != "urgent":
            check_priority(user, out.get("priority"))
        given_setup = "choose_setup" not in user["permissions"]      # the admins' default setup: its methods need no permission of this person
        if given_setup:                                                # the default setup; kept when someone else's request is changed
            kept = (before or {}).get("data", {})
            out.pop("setup", None)
            if kept.get("setup") is not None:
                out["setup"] = kept["setup"]
            else:
                out["profile"] = kept.get("profile") or self.accounts.default_setup()
            if out.get("profile") == "standard" and not setup.available():   # nothing to check it with here: no profile is standard
                out.pop("profile")
            elif out.get("profile") == "standard" and set(out.get("methods") or []) - set(METHODS):   # standard and slow ones beside it (TODO 171)
                out.pop("profile")
        if out.get("setup") is not None or out.get("profile") is not None:
            if out.get("setup") is not None and out.get("profile") is not None:
                raise AccountError("a processing setup or a profile, not both")
            text = out["setup"] if out.get("setup") is not None else setup.profile_text(out["profile"])
            checked = setup.check(text)
            if not checked.get("ok"):
                raise AccountError(f"the processing setup: {checked.get('error')}")
            methods = checked["settings"]["methods"]
            out["methods"] = sorted({m["method"] for m in methods})
            out["mask"] = all(m["masked"] for m in methods)
        given_setup = given_setup and (out.get("profile") is not None or out.get("setup") is not None)   # else the methods are their own choice
        kept = set((before or {}).get("data", {}).get("methods") or [])    # an approver may change someone's request that has them
        refused = set() if given_setup else set(out.get("methods") or []) - set(methods_for(user["permissions"])) - kept
        if refused:
            raise AccountError(", ".join(f"{m.upper() if m != 'toybox' else 'toybox'} needs the permission ac_{m}" for m in sorted(refused)))
        captures = out.get("captures")
        if setup.available() and isinstance(captures, list) and captures and all(isinstance(c, str) and CAPTURE.fullmatch(c) for c in captures):
            _, text = setup.profile_of({**out, "methods": out.get("methods") or []})
            todo = setup.todo(text, [c.split()[0] for c in captures], out.get("up_to") or "L2", out.get("georeferencing"))
            done = [c.split()[0] for c in captures if not todo.get(c.split()[0])]
            if done:
                raise AccountError(f"{len(done)} of the captures have all the results of this setup already ({', '.join(done[:3])}"
                                   f"{' ...' if len(done) > 3 else ''}): leave them out. Results are never made again with the same settings")
        return out

    def tried(self, names) -> dict[str, str]:
        """{capture: "failed" or "processed"} of these captures that were processed here before (their L1C step done) or
        have a failed step, read from their state.json in the library."""
        out = {}
        for name in names:
            try:
                steps = json.loads((self.runs.capture_folder(name) / "state.json").read_text())
            except (OSError, ValueError):
                continue
            if not isinstance(steps, dict):
                continue
            status = {k: v.get("status") for k, v in steps.items() if isinstance(v, dict)}
            if "failed" in status.values():
                out[name] = "failed"
            elif any(k.split(".")[0] == "l1c" and v == "done" for k, v in status.items()):
                out[name] = "processed"
        return out

    def check_again(self, user: dict, data) -> None:
        """Processing without a person deciding (permission process) only for captures not tried here before: captures
        processed here or with a failed step need the permission reprocess (or queue), else a request for an approver."""
        if set(AGAIN) & set(user["permissions"]) or not isinstance(data, dict) or not isinstance(data.get("captures"), list):
            return
        tried = self.tried(dict.fromkeys(str(c).split()[0] for c in data["captures"] if str(c).strip()))
        if tried:
            failed = [n for n, why in tried.items() if why == "failed"]
            names = ", ".join(list(tried)[:3]) + (" ..." if len(tried) > 3 else "")
            raise AccountError(f"{len(tried)} of the captures were processed here before or failed ({names}"
                               f"{f'; {len(failed)} failed' if failed else ''}): processing them again needs the permission "
                               "reprocess. Leave them out, or send them as a request for a person to decide")

    def process_directly(self, user: dict, data: dict) -> dict:
        """Permission process: the captures are processed at once, as a request done by their person. Over their allocation it
        becomes an ordinary request for who approves (then a reason is needed)."""
        mode, wanted = data.get("mode", "queue"), data.get("data")
        if mode not in ("now", "queue"):
            raise AccountError("start: now or queue")
        if "process" not in user["permissions"]:
            raise AccountError("your account cannot process directly: send a request")
        if mode == "now" and "process_now" not in user["permissions"]:
            raise AccountError("processing at once needs the permission process_now: queue it instead")
        if not isinstance(wanted, dict):
            raise AccountError("not a request")
        known = known_captures(self.reports)
        wanted = self.with_setup(user, wanted)
        self.check_again(user, wanted)
        clean = check_request("processing", {**wanted, "reason": "-"}, known)      # checked here for the units; the reason is optional
        units, _ = self.runs.units({"data": clean})
        try:
            self.usage.check_process(user, units)
        except OverAllocation as over:
            if not str(wanted.get("reason") or "").strip():
                raise AccountError(f"{over}. It can be sent as a request for an approver: please say what it is for") from None
            return {"id": self.accounts.add_request(user, "processing", wanted, known, over=str(over)), "request": True, "why": str(over)}
        number = self.accounts.add_direct(user, wanted, known)
        try:
            self.start_request(user, number, mode)
        except AccountError as error:                     # kept as their own, approved: they can start it again from their requests
            return {"id": number, "started": False, "why": str(error)}
        return {"id": number, "started": mode}

    def capture_names(self) -> set:
        try:
            return {c["name"] for c in load_json(Path(self.catalog) / "captures.json")["captures"]}
        except (OSError, ValueError, KeyError):
            return set()

    def processed_names(self) -> set:
        """The catalog's captures that have products here (what an order can download)."""
        try:
            return {c["name"] for c in load_json(Path(self.catalog) / "captures.json")["captures"] if c.get("processed")}
        except (OSError, ValueError, KeyError):
            return set()

    def gone_for(self, user) -> set:
        """The captures this person (or a visitor) may not see: none (a hidden dataset hides only itself, not its captures)."""
        return set()

    def seen_here(self, user: dict) -> dict:
        """{capture: footprint} of what this person sees in the catalog now."""
        return dict(footprints(self.catalog))


class FilePart(Response):
    """A file, or a part of it, read in blocks in a worker thread. ``done(sent)`` is told the bytes that went out, also when
    the visitor broke the download off (a metered download is charged for those; a break during the last block counts it)."""

    def __init__(self, path: Path, start: int, length: int, status: int, headers: dict, body: bool = True, done=None):
        super().__init__(None, status, headers={**headers, "Content-Length": str(length)})
        self.path, self.start, self.length, self.send_body, self.done = path, start, length, body, done

    async def __call__(self, scope, receive, send):
        await send({"type": "http.response.start", "status": self.status_code, "headers": self.raw_headers})
        sent, told = 0, False
        try:
            if self.send_body:
                async with anyio.create_task_group() as group:
                    async def gone():                                  # the visitor went away: stop reading
                        while (await receive())["type"] != "http.disconnect":
                            pass
                        group.cancel_scope.cancel()
                    group.start_soon(gone)
                    async with await anyio.open_file(self.path, "rb") as f:
                        await f.seek(self.start)
                        left = self.length
                        while left > 0 and (block := await f.read(min(left, 1 << 20))):
                            left -= len(block)
                            if not left:                                # told before the last block: once the visitor has all
                                await self.tell(sent + len(block))      # of it, the next request finds it charged
                                told = True
                            await send({"type": "http.response.body", "body": block, "more_body": True})
                            sent += len(block)
                    group.cancel_scope.cancel()
            await send({"type": "http.response.body", "body": b""})
        except OSError:                                                 # the connection broke
            pass
        finally:
            if not told:
                with anyio.CancelScope(shield=True):
                    await self.tell(sent)

    async def tell(self, sent: int) -> None:
        if self.done and sent:
            await anyio.to_thread.run_sync(self.done, sent)


# ---- the pages of the API (GET and HEAD)
def api_health(h: Handler) -> Response:
    """For a proxy or a container: is it up, can it read."""
    ok = {"catalog": (h.catalog / "captures.json").is_file(), "accounts": h.accounts.healthy()}
    return h.send_json({"ok": all(ok.values()), **ok}, 200 if all(ok.values()) else 503)


def api_me(h: Handler) -> Response:
    user = h.user()
    return h.send_json({"user": user and {"name": user["name"], "role": user["role"], "api_only": bool(user.get("api_only")), "permissions": user["permissions"], "approves": user["approves"], "publishes": user["publishes"], "starts": user["starts"], **h.accounts.counts(user),
                                          **({"servers": SERVERS} if user["role"] == "admin" or "servers" in user["permissions"] else {})},
                        "required": h.require_login, "needs_email": h.accounts.needs_email(user), "may": h.may(user), "limits": h.accounts.order_limits(user), "asking": h.accounts.asking(), "scripts": bool(h.accounts.option("scripts")), "api_keys": bool(h.accounts.option("api_keys")), "metered": h.usage.limited(),
                        "email_signin": list(h.accounts.signin_domains), "mail": h.mail_sent(), "banner": h.accounts.banner(), "site": site_version()})


def api_admin(h: Handler) -> Response:
    """Management: the accounts and settings, usage, the logs (admins only)."""
    user, parts = h.user(), h.parts
    if not user or user["role"] != "admin":
        return h.send_json({"error": "only admins"}, 403 if user else 401)
    if parts == ["api", "admin"]:
        a = h.accounts
        return h.send_json({"datasets_shown": a.datasets_shown(catalog_datasets(h.catalog)), "users": a.users(), "permissions": PERMISSIONS, "askable": ASKABLE, "limits": a.order_defaults(), "asking": a.asking(), "options": a.options(), "account_requests": a.account_requests(), "jobs": h.jobs.view(), "audit": a.audit(),
                            "system": system(h.root, h.catalog, h.reports), "mail": h.mail_state(user), "runs_cleared": a.runs_cleared(), "banner": a.banner(), "default_setup": a.default_setup(), "api_keys": a.api_keys(),
                            "request_states": [{"kind": r["kind"], "status": r["status"]} for r in a.requests()]})   # the overview's counts (no capture states read)
    if parts == ["api", "admin", "usage"]:
        u = h.usage
        return h.send_json({"settings": u.settings(), "people": u.people(), "lines": u.lines(limit=5000), "kinds": KINDS, "limits": SETTINGS})
    if parts == ["api", "admin", "reprocess"]:                  # the library reprocess: the current or last one
        return h.send_json({"reprocess": h.reprocess.status()})
    if parts == ["api", "admin", "reprocess", "plan"]:          # what a new one would do (reads every state.json: seconds)
        q = parse_qs(h.query or "")                # ?up_to=L2A&methods=ocsmart,machi (no methods: all); the plan is the same whatever the georeferencing
        methods = q["methods"][0].split(",") if q.get("methods") else None
        try:
            which = reprocess_which(h, {"dataset": (q.get("dataset") or [""])[0], "captures": [c for c in (q.get("captures") or [""])[0].split(",") if c] or None,
                                        "before": (q.get("before") or [""])[0], "older": (q.get("older") or [""])[0] in ("1", "true")})
            plan = h.reprocess.plan((q.get("up_to") or ["L2"])[0], methods, which)
        except AccountError as e:
            return h.send_json({"error": str(e)}, 400)
        return h.send_json({"captures": len(plan["captures"]), "library": plan["library"], "median": plan["median"], "found": plan["found"], "which": plan["which"], "newest": plan["newest"],
                            "levels": LEVELS, "georeferencing": REPROCESS_GEOREF, "hours": {w: round(h.reprocess.hours(plan, w), 1) for w in (1, 2, 3, 4)}})
    if parts == ["api", "admin", "logs", "summary"]:
        return h.send_json(logs.summary(h.root))
    if parts[:3] == ["api", "admin", "logs"] and len(parts) == 4 and parts[3] in ("steps", "jobs", "actions"):
        return h.send_json(h.accounts.audit(10000) if parts[3] == "actions" else getattr(logs, parts[3])(h.root)[:20000])   # the newest; the rest stays in the files
    if parts[:3] == ["api", "admin", "log"] and len(parts) == 5 and (text := logs.read(h.root, parts[3], parts[4])) is not None:
        return h.send_json({"text": text})
    return h.send_json({"error": "no such page"}, 404)


def api_ratings(h: Handler) -> Response:
    """Ratings of everyone (averages), one's own and one's favourites; or of one capture."""
    user, parts = h.user(), h.parts
    if h.require_login and not user:
        return h.sign_in_first()
    gone = h.gone_for(user)
    if len(parts) == 3:
        if parts[2] in gone or parts[2] not in h.capture_names():
            return h.send_json({"error": "no such capture"}, 404)
        return h.send_json(h.ratings.of(parts[2], user))
    mine = h.ratings.mine(user) if user else {}
    return h.send_json({"ratings": h.ratings.summary(gone), "mine": {k: v for k, v in mine.items() if k not in gone}})


def api_featured(h: Handler) -> Response:
    """The front page's featured captures, in order."""
    user = h.user()
    if h.require_login and not user:
        return h.sign_in_first()
    return h.send_json({"featured": h.featured.list(user, h.gone_for(user)), "may": may_feature(user)})


def api_popular(h: Handler) -> Response:
    """The front page's Popular: counts only, never who."""
    user = h.user()
    if h.require_login and not user:
        return h.sign_in_first()
    return h.send_json({"popular": h.popular.list(h.gone_for(user))})


def api_hidden(h: Handler) -> Response:
    """Captures hidden as bad quality: for everyone, and one's own."""
    user = h.user()
    if h.require_login and not user:
        return h.sign_in_first()
    return h.send_json(h.hides.lists(user, h.gone_for(user)))


def api_places(h: Handler) -> Response:
    user = h.user()
    return h.send_json({"places": h.places.list(user)}) if user else h.sign_in_first()


def api_usage(h: Handler) -> Response:
    user = h.user()
    if not user:
        return h.sign_in_first()
    return h.send_json({**h.usage.allowance(user), "lines": h.usage.lines(user["name"], limit=200), "kinds": KINDS})


def api_sets(h: Handler) -> Response:
    user = h.user()
    return h.sign_in_first() if h.require_login and not user else h.send_json(h.accounts.sets(user))


def api_queue(h: Handler) -> Response:
    """The queue's state: in full for who manages it, the public view for who may submit processing."""
    user = h.user()
    perms = set(user["permissions"]) if user else set()
    if "queue" in perms:
        return h.send_json({**h.queue_view(), "manage": True, **({"request_workers": h.accounts.option("request_workers")} if user["role"] == "admin" else {})})
    if perms & SEES_QUEUE:
        return h.send_json(h.queue_public(user))
    return h.send_json({"error": "You do not have permission to see the processing queue: it needs a permission to request or run processing." if user else "sign in first"}, 403 if user else 401)


def _latest_requests(h: Handler, names) -> dict[str, dict]:
    """{capture: the latest processing request it was in}."""
    names, latest = set(names), {}
    for q in sorted(h.accounts.requests(), key=lambda q: q["created"]):
        if q["kind"] == "processing":
            for name in {str(x).split(" ")[0] for x in q["data"].get("captures", [])} & names:
                latest[name] = q
    return latest


def api_queue_failed(h: Handler) -> Response:
    """For who manages the queue: every capture whose processing has a failed step now (its state.json), why, whether trying again
    can help, the latest processing request it was in (its setup is used to try again) and whether a waiting or running job will
    still take it."""
    user = h.user()
    if not (user and "queue" in user["permissions"]):
        return h.send_json({"error": "You do not have permission to manage the processing queue." if user else "sign in first"}, 403 if user else 401)
    caps: dict[str, dict] = {}
    for r in logs.steps(h.root):
        if r["status"] != "failed" or r.get("profile"):                      # the one library only (not the per-profile ones of before)
            continue
        c = caps.setdefault(r["capture"], {"capture": r["capture"], "time": r["time"], "steps": []})
        c["steps"].append({"step": r["step"], "why": r.get("why") or r["note"][:200], "again": r.get("again"),   # not explained: failed only because an earlier step did
                           **({} if "again" in r else {"follows": True})})
        c["time"] = max(c["time"], r["time"])
        if r["step"] == "fetch" and (m := re.search(r"no L1A on the server: (https?://\S+)", r["note"])):
            c["check"] = ("l1a", m.group(1))
        elif "no coordinates" in r["note"] and "check" not in c:
            c["check"] = ("georef", None)
    latest = _latest_requests(h, caps.keys())
    for name, c in caps.items():
        again = [x["again"] for x in c["steps"] if not x.get("follows")]
        c["again"] = True if True in again else False if again and all(a is False for a in again) else None
        q = latest.get(name)
        if q:
            pending = q["status"] in ("queued", "running") and h.runs.progress(q["id"]).get(name) in ("waiting", "started")
            c["request"] = {"id": q["id"], "status": q["status"], "user": q["user"], "pending": pending}
    _server_now(h, caps)
    return h.send_json({"captures": sorted(caps.values(), key=lambda c: c["time"], reverse=True)})


_SERVER: dict[str, tuple[float, bool | None]] = {}     # url -> (when it was checked, whether the capture server has it; None: no answer)
SERVER_TTL = 1800                                       # seconds an answer of the capture server is kept


def _server_has(urls) -> dict[str, bool | None]:
    """Whether the capture server has these files now (HEAD), each asked again after SERVER_TTL."""
    now = time.time()
    todo = [u for u in set(urls) if now - _SERVER.get(u, (0.0, None))[0] > SERVER_TTL]

    def head(url):
        try:
            with urlopen(UrlRequest(url, method="HEAD"), timeout=10):
                return url, True
        except HTTPError as error:
            return url, False if error.code == 404 else None
        except (OSError, ValueError):
            return url, None
    if todo:
        with ThreadPoolExecutor(8) as pool:
            for url, has in pool.map(head, todo):
                _SERVER[url] = (time.time(), has)
    return {u: _SERVER[u][1] for u in urls}


def _server_now(h: Handler, caps: dict[str, dict]) -> None:
    """A retry of a capture that failed for want of something on the capture server (its L1A, or the indirect georeferencing
    for a position) helps only once the server has it: asked now, and the Retry verdict and a line ("server") set by the answer."""
    urls = {}
    for name, c in caps.items():
        kind, url = c.pop("check", (None, None))
        if kind == "georef":
            try:
                base = json.loads((h.runs.capture_folder(name) / "state.json").read_text()).get("fetch", {}).get("url")
            except (OSError, ValueError, AttributeError):
                base = None
            url = base + "processing-temp/latitudes_indirectgeoref.dat" if isinstance(base, str) and base.startswith("http") else None
        if kind and url:
            urls[name] = (kind, url)
    has = _server_has([u for _, u in urls.values()])
    at = datetime.now(timezone.utc).strftime("%H:%M UTC")
    for name, (kind, url) in urls.items():
        what, c = "the L1A" if kind == "l1a" else "the indirect georeferencing", caps[name]
        if has[url] is True:
            c["again"], c["server"] = True, f"The capture server has {what} now: a retry should work."
        elif has[url] is False:
            c["again"], c["server"] = False, f"Checked {at}: the capture server still has no {what[4:]}, so a retry now fails the same way."
        else:
            c["server"] = f"The capture server did not answer when asked for {what}."


def api_request_log(h: Handler) -> Response:
    """A request's run log: its own person's, or staff's. ?from=N: only what was written after byte N (following a run);
    ?full=1: the whole log as a file. With each capture's steps of this run and the reasons of failed ones."""
    user, parts = h.user(), h.parts
    try:
        request = h.accounts.request(int(parts[2])) if user else None
    except AccountError:
        request = None
    if not user or request is None or not (request["user"] == user["name"] or {"queue", "start_processing"} & set(user["permissions"])):
        return h.send_json({"error": "no such request of yours" if user else "sign in first"}, 404 if user else 401)
    q, rid = parse_qs(h.query or ""), request["id"]
    if q.get("full"):                                       # the whole log, as a file
        return h.send_download(f"request-{rid}-run.log", h.runs.log_text(rid, most=None)["log"])
    try:
        start = int(q["from"][0]) if "from" in q else None   # only what was written since a read that ended there
    except ValueError:
        return h.send_json({"error": "from: a byte offset"}, 400)
    part = h.runs.log_text(rid, start=start, most=512 << 10)
    staff = bool({"queue", "start_processing"} & set(user["permissions"]))
    return h.send_json({"id": rid, "status": request["status"], **part, "progress": h.runs.progress(rid),
                        "steps": h.runs.steps(rid), "failures": h.runs.failures(rid, raw=staff)})


def is_staff(user: dict) -> bool:
    return user["role"] == "admin" or bool(STAFF & set(user["permissions"]))


def api_requests_of(h: Handler) -> Response:
    """The processing requests a capture was in (its page links them)."""
    user, name = h.user(), h.parts[3]
    if not user:
        return h.sign_in_first()
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,200}", name):
        return h.send_json({"error": "no such capture"}, 400)
    staff = is_staff(user)
    mine = [{"id": r["id"], "status": r["status"], "created": r["created"], "methods": r["data"].get("methods", []), "pages": bool(r["data"].get("pages")),
             **({"user": r["user"]} if staff else {}), "own": r["user"] == user["name"]}
            for r in h.accounts.requests(None if staff else user)
            if r["kind"] == "processing" and any(str(c).split(" ")[0] == name for c in r["data"].get("captures", []))]
    return h.send_json({"capture": name, "requests": mine[:50]})


def api_requests_open(h: Handler) -> Response:
    """The captures in open processing requests (Capture processing marks them)."""
    user = h.user()
    if not user:
        return h.sign_in_first()
    staff = is_staff(user)
    out: dict[str, dict] = {}
    for r in h.accounts.requests():
        if r["kind"] != "processing" or r["status"] not in ("new", "accepted", "queued", "running"):
            continue
        own = r["user"] == user["name"]
        progress = h.runs.progress(r["id"]) if r["status"] in ("queued", "running") else {}
        for c in r["data"].get("captures", []):
            name = str(c).split(" ")[0]
            state = progress.get(name) or ("waiting" if r["status"] in ("queued", "running") else r["status"])
            if state == "done" or (name in out and out[name].get("own") and not own):
                continue
            out[name] = {"status": r["status"], "state": state, "own": own, **({"id": r["id"]} if own or staff else {})}
    return h.send_json({"captures": out})


def api_queue_file(h: Handler) -> Response:
    """One job's files, as one text file to download."""
    user, parts = h.user(), h.parts
    if not (user and "queue" in user["permissions"]):
        return h.send_json({"error": "You do not have permission to see the processing queue." if user else "sign in first"}, 403 if user else 401)
    try:
        text = h.job_files(parts[3], parts[4])
    except AccountError as error:
        return h.send_json({"error": str(error)}, 404)
    return h.send_download(parts[4].removesuffix(".job") + ".txt", text)


def api_setup(h: Handler) -> Response:
    """The Processing setup's options (hypso-workflow)."""
    user = h.user()
    if not user:
        return h.sign_in_first()
    try:
        options = h.runs.setup.options()
    except AccountError as error:
        return h.send_json({"error": str(error)}, 503)
    perms = user["permissions"]
    return h.send_json({"options": options, "default_setup": h.accounts.default_setup(),
                        "may": {"save": "setups" in perms, "urgent": "process_now" in perms,
                                **{k: k in perms for k in ("reprocess", "experimental", "request", "process", "process_now", "choose_setup")}}})


def api_setups(h: Handler) -> Response:
    """The processing setups (profiles), for everyone signed in."""
    user = h.user()
    return h.send_json({"profiles": h.runs.setup.profiles(), "may": "setups" in user["permissions"]}) if user else h.sign_in_first()


def api_decide(h: Handler) -> Response:
    user = h.user()
    allowed = bool(user and (user["approves"] or user["role"] == "admin"))
    return h.send_json(h.runs.with_progress(h.accounts.to_decide(user), raw=True) if allowed else {"error": "only approvers"}, 200 if allowed else 403 if user else 401)


def api_own(h: Handler) -> Response:
    """One's own orders, requests (with their progress), inbox, profile, data."""
    user, what = h.user(), h.parts[1]
    if not user:
        return h.sign_in_first()
    value = getattr(h.accounts, what)(user)
    return h.send_json(h.runs.with_progress(value) if what == "requests" else dict(value) if what in ("profile", "my_data") else list(value))


def validation_file(rest: list, folder: Path, shared: bool = True) -> Path | None:
    """A file of the validation (TODO 174) under ``folder``, from the parts of its address after reports/validation/ (or
    after a HYPSO satellite's folder in it, HYPSO_FOLDERS, which holds its own overview, report and Satellites view; the
    captures' files and the whole table, ``shared``, only in reports/validation/); None when the address is none of them."""
    if len(rest) == 1 and VALIDATION_FILE.fullmatch(rest[0]):
        return folder / rest[0]                                # <capture>.json, .matchups.csv, .spectra.csv; validation.json; satellites.json
    if rest[:1] == ["report"] and len(rest) in (3, 4) and rest[1] in NETWORKS \
            and (rest[2:] == ["index.json"] or (len(rest) == 4 and rest[2] in ("figures", "tables") and ANALYSIS_FILE.fullmatch(rest[3]))):
        return folder.joinpath(*rest)                          # the analysis report of the validation (hypso-analysis' make_report)
    if rest[:3] == ["report", "hypernets", "hyperspectral"] and HYPER_FILE.fullmatch(rest[-1]) \
            and rest[3:-1] in (["figures"], ["tables"], ["figures", "matchups"]):
        return folder.joinpath(*rest)                          # HYPSO against WATERHYPERNET on HYPSO's bands
    if shared and len(rest) == 2 and rest[0] == "tables" and rest[1] in VALIDATION_TABLES:
        return folder.joinpath(*rest)                          # the whole matchup table, to download
    return None

def files(h: Handler) -> Response:
    """Every other address: the site, the catalog's JSON, the listed files, the reports and swaths, the previews of captures
    on the servers. Where a file is comes from the catalog, never from the address."""
    if any("\0" in p for p in h.parts):                                   # %00 in an address (scanners): no such file, not an error
        return h.send_error(404)
    parts = by_capture(h.catalog, h.parts)
    path = None
    if h.api_key() and h.user() is None and h.key_problem:                 # a script with a wrong key: told so, not served as a visitor
        r = h.send_json({"error": h.key_problem[1], "status": h.key_problem[0]}, h.key_problem[0])
        if h.key_problem[0] == 429:
            r.headers["Retry-After"] = "900"
        return r
    if h.require_login and parts and parts[0] not in OPEN_FOLDERS and parts[0] not in OPEN and not h.user() and not h.key_opens(parts):
        return h.sign_in_first()
    # datasets shown to admins only (until an admin shows them): for everyone else the dataset is not in the list of
    # datasets (like a private playlist); its captures, pictures, reports and files are there for everyone as usual
    if parts == ["catalog", "datasets.json"]:
        hidden = h.accounts.hidden_datasets(h.user(), catalog_datasets(h.catalog))
        if hidden and (h.catalog / "datasets.json").is_file():
            return h.send_json(without_hidden("datasets.json", load_json(h.catalog / "datasets.json"), hidden, set()))
    if parts[:1] == ["catalog"] and len(parts) == 2 and parts[1] in CATALOG_FILES:
        path = h.catalog / parts[1]
    elif parts[:1] == ["files"] and len(parts) >= 4:
        path = find_file(h.catalog, parts[1], parts[2], "/".join(parts[3:]))
    elif parts[:2] == ["api", "preview"] and len(parts) == 5:                # a capture on the servers: for people who may request
        if not h.user():
            return h.sign_in_first()
        path = preview(h.reports, parts[2], parts[3], parts[4], known_captures(h.reports))
    elif parts == ["reports", "available.json"]:
        return h.send_json(available_reports(h.catalog, h.reports))
    elif len(parts) == 2 and parts[0] == "reports" and REPORT_FILE.fullmatch(parts[1]):
        path = h.reports / parts[1]
    elif parts[:2] == ["reports", "validation"] and (found := validation_file(parts[2:], h.reports / "validation")
                                                     or (len(parts) > 3 and parts[2] in HYPSO_FOLDERS
                                                         and validation_file(parts[3:], h.reports / "validation" / parts[2], shared=False))):
        path = found
    elif parts[:1] == ["swaths"] and (len(parts) == 4 or (len(parts) == 5 and parts[3] in ("direct", "indirect"))):   # a georeferencing version's in its folder
        path = find_report(h.catalog, h.reports / "swaths", parts[1], parts[2], "/".join(parts[3:]))
    elif parts[:1] == ["reports"] and len(parts) >= 4:
        path = find_report(h.catalog, h.reports, parts[1], parts[2], "/".join(parts[3:]))
    elif not parts:
        path = SITE / "index.html"
    elif parts[0] not in ("catalog", "files", "reports", "swaths", "api") and ".." not in parts:
        path = (SITE / Path(*parts)).resolve()
        path = path if path.is_relative_to(SITE) else None
    if path is None or not path.is_file():
        return h.send_error(404)
    # view only: pictures and pages, no data files
    if parts and ((parts[0] == "files" and not parts[3:4] == ["images"]) or (parts[0] in ("reports", "swaths") and path.suffix not in (".png", ".webp", ".jpg", ".svg", ".json", ".html"))) and h.may(h.user()) == "view" and not h.key_opens(parts):
        return h.send_json({"error": "your account can view but not download"}, 403)
    size = path.stat().st_size
    metered = parts[:1] == ["files"] and len(parts) >= 4 and parts[3:4] != ["images"]           # data files, not pictures
    payer = (h.user() or h.accounts.key_owner(h.headers.get("X-Download-Key"), parts[2])) if metered else None
    if metered and h.query == "check":                       # the site asks first, when a download quota is set
        try:
            h.usage.check_download(payer, size)
            return h.send_json({"ok": True, "size": size})
        except AccountError as error:
            return h.send_json({"error": str(error)}, 402)
    if h.proxy_files and (inner := h.inner_url(path)):
        return h.hand_over(inner, path, parts, metered, payer, size)
    if not metered and not h.headers.get("Range"):           # the site's own files, catalog, reports, pictures: cached, compressed
        return h.send_cached(path, parts)
    span = byte_range(h.headers.get("Range", ""), size)      # downloads can go on after an interruption
    if span is None:
        return h.send_error(416)
    start, end, status = span
    if metered and h.body:
        try:
            h.usage.check_download(payer, end - start + 1)
        except AccountError as error:
            return h.send_json({"error": str(error)}, 402)
    headers = {"Content-Type": mimetypes.guess_type(path.name)[0] or "application/octet-stream", "Accept-Ranges": "bytes", "Cache-Control": cache_for(path, parts)}
    if status == 206:
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
    if path.suffix == ".nc":
        headers["Content-Disposition"] = f'attachment; filename="{path.name}"'
    usage = h.usage

    def charge(sent: int) -> None:                              # what went out, also when the download broke off
        try:
            usage.charge_download(payer["name"] if payer else "(visitor)", "/".join(parts[1:]), parts[2], sent)
        except sqlite3.Error as error:
            print(f"usage: {error}", file=sys.stderr)
    return FilePart(path, start, end - start + 1, status, headers, h.body, charge if metered else None)


GETS = [("/api/health", api_health), ("/api/me", api_me), ("/api/admin", api_admin), ("/api/admin/{rest:path}", api_admin),
        ("/api/ratings", api_ratings), ("/api/ratings/{capture}", api_ratings), ("/api/featured", api_featured), ("/api/popular", api_popular),
        ("/api/hidden", api_hidden), ("/api/places", api_places), ("/api/usage", api_usage), ("/api/sets", api_sets), ("/api/queue", api_queue), ("/api/queue/failed", api_queue_failed),
        ("/api/requests/of/{capture}", api_requests_of), ("/api/requests/open", api_requests_open), ("/api/requests/{id:int}/log", api_request_log),
        ("/api/queue/file/{where}/{name}", api_queue_file), ("/api/setup", api_setup), ("/api/setups", api_setups), ("/api/decide", api_decide),
        *((f"/api/{what}", api_own) for what in ("orders", "requests", "inbox", "profile", "my_data")),
        *api_v1.ROUTES, ("/{path:path}", files)]


# ---- the actions (POST /api/<action>, a JSON body, only from this site's own pages)
def word(data: dict, key: str) -> str:
    return data[key] if isinstance(data.get(key), str) else ""


def act_login(h, data, user):
    return h.send_json({"ok": True}, cookie=h.cookie(h.accounts.login(word(data, "name"), word(data, "password"), h.address())))


def act_login_key(h, data, user):
    """Sign in on the website with an API key (accounts that have no password): a session cookie, as with a password."""
    return h.send_json({"ok": True}, cookie=h.cookie(h.accounts.key_login(word(data, "key"), h.address())))


def act_join(h, data, user):
    return h.send_json({"ok": True}, cookie=h.cookie(h.accounts.join(word(data, "token"), word(data, "password"))))


def act_logout(h, data, user):
    if h.token():
        h.accounts.logout(h.token(), bool(data.get("everywhere")))
    return h.send_json({"ok": True}, cookie=h.cookie(None))


def act_ask_account(h, data, user):
    h.accounts.ask_account(user, data, h.address())
    return h.send_json({"ok": True})


def act_forgot(h, data, user):
    """The same answer whether or not there is such an account."""
    h.accounts.forgot(word(data, "who"), h.address())
    return h.send_json({"ok": True})


def act_reset(h, data, user):
    return h.send_json({"ok": True}, cookie=h.cookie(h.accounts.reset_password(word(data, "token"), word(data, "password"))))


def act_verify(h, data, user):
    return h.send_json({"address": h.accounts.verify_email(word(data, "token"))})


def act_signin_ask(h, data, user):
    h.accounts.signin_ask(word(data, "email"), h.address())
    return h.send_json({"ok": True})


def act_signin(h, data, user):
    return h.send_json({"ok": True}, cookie=h.cookie(h.accounts.signin(word(data, "token"))))


def admin_prune(h, data, user):
    """Delete older entries now, once."""
    days = data.get("days")
    if not isinstance(days, int) or isinstance(days, bool) or not 1 <= days <= 3650:
        raise AccountError("days from 1 to 3650")
    what = word(data, "what")
    if what == "jobs":
        n = logs.purge(h.root, days)
    elif what in ("user", "admin"):
        n = h.accounts.prune(what, days)
    else:
        raise AccountError("no such log")
    h.accounts.note(user["name"], "prune log", f"{what} older than {days} days: {n}")
    return h.send_json({"deleted": n})


def admin_usage(h, data, user, what):
    u = h.usage
    if what == "usage_settings":
        detail = ", ".join(f"{k} {v}" for k, v in u.set_settings(data).items())
    else:
        u.set_limits(word(data, "name"), data)
        detail = f"{word(data, 'name')}: {data.get('quota_process_units')} units, {data.get('quota_download_gb')} GB"
    h.accounts.note(user["name"], what.replace("_", " "), detail)
    return h.send_json({"ok": True})


def admin_default_setup(h, data, user):
    """The setup of who may not choose one (permission choose_setup)."""
    name = word(data, "name")
    h.runs.setup.profile_text(name)                 # an existing profile, else AccountError
    h.accounts.set_default_setup(name)
    h.accounts.note(user["name"], "default setup", name)
    return h.send_json({"default_setup": name})


def admin_banner(h, data, user):
    """The message at the top of every page; empty: none."""
    text = h.accounts.set_banner(data.get("text") if isinstance(data.get("text"), str) else "")
    h.accounts.note(user["name"], "banner", text or "removed")
    return h.send_json({"banner": text})


def reprocess_which(h, data: dict) -> dict:
    """What a reprocess is narrowed to (TODO 171): a dataset's captures or a list of captures, steps done before a day,
    corrections of an older version."""
    dataset, captures = data.get("dataset") or "", data.get("captures")
    names, scope = None, "the library"
    if dataset:
        if not isinstance(dataset, str):
            raise AccountError("dataset: a name")
        names = {c["name"] for c in load_json(Path(h.catalog) / "captures.json")["captures"] if any(d["dataset"] == dataset for d in c.get("datasets", []))}
        if not names:
            raise AccountError(f"no dataset {dataset} (or it has no captures)")
        scope = f"dataset {dataset}"
    elif captures is not None:
        if not isinstance(captures, list) or not 1 <= len(captures) <= 20000 or not all(isinstance(c, str) for c in captures):
            raise AccountError("captures: a list of 1 to 20000 names")
        names, scope = {c.split()[0] for c in captures if c.strip()}, f"{len(captures)} chosen captures"
    return {"names": names, "before": data.get("before") or None, "older": bool(data.get("older")), "scope": scope}


def admin_reprocess(h, data, user):
    """Start the library reprocess (workers 1 to 4) or stop the one running (finished captures stay reprocessed)."""
    action = data.get("action")
    if action == "start":
        up_to, methods, georef = data.get("up_to") or "L2", data.get("methods"), data.get("georeferencing")
        which = reprocess_which(h, data)
        n = h.reprocess.start(user["name"], data.get("workers"), up_to, methods, georef, which)
        h.accounts.note(user["name"], "reprocess start", f"{n}: {data.get('workers')} workers, {up_to}, " + (", ".join(methods) if methods else "all corrections")
                        + (f", georeferencing {georef}" if georef else "") + (f", {which['scope']}" if which.get("scope") else "")
                        + (f", done before {which['before']}" if which.get("before") else "") + (", older versions only" if which.get("older") else ""))
        return h.send_json({"id": n})
    if action == "stop" and isinstance(data.get("id"), int):
        h.reprocess.stop(data["id"], user["name"])
        h.accounts.note(user["name"], "reprocess stop", str(data["id"]))
        return h.send_json({"ok": True})
    raise AccountError("reprocess: start (workers) or stop (id)")


def admin_run(h, data, user):
    reason = h.jobs.start(word(data, "job"))
    if reason:
        raise AccountError(reason)
    h.accounts.note(user["name"], "run", word(data, "job"))
    return h.send_json({"ok": True})


def admin_regenerate(h, data, user):
    """A capture's figures made again (its pictures of products, then its analysis pages), by the worker: after a change
    of the pictures (portal/build/products.yaml) or of the analysis."""
    names = data.get("captures")
    if not isinstance(names, list) or not names or len(names) > 500 or not all(isinstance(n, str) for n in names):
        raise AccountError("give the captures, at most 500")
    unknown = sorted(set(names) - h.capture_names())
    if unknown:
        raise AccountError(f"not in the catalog: {', '.join(unknown[:5])}")
    if not outbox.alive(h.jobs.root):
        raise AccountError("the portal's worker is not running (python -m portal.worker): nothing can be started")
    outbox.put(h.jobs.root, "regenerate", captures=sorted(set(names)))
    h.accounts.note(user["name"], "regenerate", ", ".join(sorted(set(names))[:20]))
    return h.send_json({"ok": True, "captures": len(set(names))})


ADMIN_ACTIONS = {"prune": admin_prune, "regenerate": admin_regenerate, "usage_settings": lambda h, d, u: admin_usage(h, d, u, "usage_settings"),
                 "usage_limits": lambda h, d, u: admin_usage(h, d, u, "usage_limits"), "default_setup": admin_default_setup,
                 "banner": admin_banner, "run": admin_run, "reprocess": admin_reprocess}


def act_validation_again(h, data, user):
    """A capture's in-situ matchups looked for again (Validation), by the worker: AERONET-OC asked again for its days instead
    of the answers kept from before, for a capture matched before its in-situ data was published. Admins and the permission
    insitu."""
    if "insitu" not in user["permissions"]:
        raise AccountError("looking for in-situ data again needs the permission insitu")
    names = data.get("captures")
    if not isinstance(names, list) or not names or len(names) > 50 or not all(isinstance(n, str) for n in names):
        raise AccountError("give the captures, at most 50")
    unknown = sorted(set(names) - (h.capture_names() - h.gone_for(user)))
    if unknown:
        raise AccountError(f"not in the catalog: {', '.join(unknown[:5])}")
    if not outbox.alive(h.jobs.root):
        raise AccountError("the portal's worker is not running (python -m portal.worker): nothing can be started")
    outbox.put(h.jobs.root, "insitu", captures=sorted(set(names)))
    h.accounts.note(user["name"], "in-situ again", ", ".join(sorted(set(names))[:20]))
    return h.send_json({"ok": True, "captures": len(set(names))})


def act_admin(h, data, user, what):
    """Management's actions (admins only): those here, the others in Accounts.manage."""
    if user is None or user["role"] != "admin":
        return h.send_json({"error": "only admins"}, 403 if user else 401)
    if what in ADMIN_ACTIONS:
        return ADMIN_ACTIONS[what](h, data, user)
    return h.send_json(h.accounts.manage(user, what, data))


def act_password(h, data, user):
    return h.send_json({"ok": True}, cookie=h.cookie(h.accounts.change_password(user, word(data, "old"), word(data, "new"))))


def act_orders(h, data, user):
    return h.send_json({"id": h.accounts.save_order(user, data.get("name"), data.get("items"), data.get("kinds"))})


def act_orders_place(h, data, user):
    """An order downloads files: only the processed captures in it count (the others in a basket go to processing)."""
    a, items = h.accounts, data.get("items")
    if isinstance(items, list):
        done = h.processed_names()
        items = [v for v in items if isinstance(v, str) and v in done]
        if not items:
            raise AccountError("none of these captures is processed: there is nothing to download")
    a.place_order(user, items, data.get("kinds"))
    return h.send_json({"ok": True, "limits": a.order_limits(user), "key": a.download_key(user, items)})


def act_orders_key(h, data, user):
    """The script of one capture."""
    if not isinstance(data.get("items"), list) or len(data["items"]) != 1 or not isinstance(data["items"][0], str):
        raise AccountError("one capture")
    return h.send_json({"key": h.accounts.download_key(user, data["items"])})


def act_orders_delete(h, data, user):
    h.accounts.delete_order(user, data.get("id") if isinstance(data.get("id"), int) else -1)
    return h.send_json({"ok": True})


def act_requests(h, data, user):
    wanted = h.with_setup(user, data.get("data")) if data.get("kind") == "processing" else data.get("data")
    return h.send_json({"id": h.accounts.add_request(user, data.get("kind"), wanted, known_captures(h.reports))})


def act_setup_check(h, data, user):
    """A profile checked; with captures: those processed with it already."""
    out = h.runs.setup.check(data.get("text"))
    names = data.get("captures")
    if out.get("ok") and isinstance(names, list) and names:
        if len(names) > 500 or not all(isinstance(c, str) and CAPTURE.fullmatch(c) for c in names):
            raise AccountError("1 to 500 captures")
        todo = h.runs.setup.todo(data["text"], [c.split()[0] for c in names])
        out["processed"] = [c for c in names if not todo.get(c.split()[0])]
    return h.send_json(out)


QUEUE_TOLD = {"pause": "was paused by {}: the job running now finishes, and the waiting jobs start when the queue is resumed.",
              "pause-after": "is pausing after the current capture, by {}: the capture being processed finishes, then the job waits in the queue with its other captures until the queue is resumed.",
              "stop": "was stopped by {}: it carries on from where it stopped when the queue is resumed (finished captures are kept).",
              "resume": "was resumed by {}: the jobs in it run again in their order."}


def act_queue(h, data, user):
    """hypso-prod's queue: pause, stop, resume, clear a job; move a waiting job; forget done ones; clear datasets' runs."""
    a, what = h.accounts, word(data, "action")
    if "queue" not in user["permissions"]:
        raise AccountError("managing the queue needs the permission queue")
    if what == "runs_clear":                    # dataset runs out of the list (Processing queue page)
        a.clear_runs(user, data)
        return h.send_json({"ok": True})
    if what == "forget":                        # done or taken-out jobs out of their list
        n = h.runs.queue_forget(word(data, "list"), data.get("jobs"), data.get("older_days"))
        a.note(user["name"], "queue forget", f"{word(data, 'list')}: {n}{' older than ' + str(data['older_days']) + ' days' if data.get('older_days') else ''}")
        return h.send_json({"ok": True, "removed": n})
    if what == "move":                          # a waiting job up, down, next or last (renamed here)
        order = h.runs.queue_move(word(data, "job"), word(data, "where"))
        a.note(user["name"], "queue move", f"{word(data, 'job')} {word(data, 'where')}")
        return h.send_json({"ok": True, "order": order})
    h.runs.queue_control(what, data.get("job"))
    a.note(user["name"], "queue " + what, str(data.get("job") or ""))
    told = QUEUE_TOLD.get(what)
    if told:                                          # the people whose processing waits or runs in it
        a.tell_requests(h.runs.in_queue(), "The processing queue " + told.format(user["name"]))
    return h.send_json({"ok": True})


def act_setup(h, data, user, what):
    """Processing setups (profiles): permission setups."""
    if "setups" not in user["permissions"]:
        raise AccountError("adding, changing and deleting processing setups needs the permission setups")
    st, name = h.runs.setup, data.get("name")
    if what == "save":
        st.save(name, data.get("text"), data.get("about", ""), user["name"])
    elif what == "change":
        st.change(name, data.get("text"), data.get("about", ""), user["name"])
    else:
        st.delete(name, user["name"])
    h.accounts.note(user["name"], what + " profile", str(name))
    return h.send_json({"ok": True})


def act_requests_priority(h, data, user):
    """Who starts it (approvers, admins): also while it waits in the queue."""
    a = h.accounts
    request = a.request(data.get("id"))
    decides = user["role"] == "admin" or ("processing" in user["approves"] and request["user"] != user["name"])
    if request["kind"] != "processing" or not (a.may_start(user, request) or decides) or request["status"] not in ("new", "accepted", "failed", "partial", "queued"):
        raise AccountError("you may not do this")
    priority = check_priority(user, data.get("priority"))
    a.set_priority(request["id"], priority, user["name"])
    h.runs.set_priority(request["id"], priority)
    return h.send_json({"ok": True})


def act_seen(h, data, user):
    h.accounts.seen(user)
    return h.send_json({"ok": True})


def act_sets_add(h, data, user):
    return h.send_json({"id": h.accounts.add_set(user, data)})


def act_sets_delete(h, data, user):
    h.accounts.delete_set(user, data.get("id"))
    return h.send_json({"ok": True})


def act_sets(h, data, user, what):
    {"change": h.accounts.change_set, "items": h.accounts.set_items, "share": h.accounts.share_set}[what](user, data)
    return h.send_json({"ok": True})


def act_profile(h, data, user):
    h.accounts.set_profile(user, data)
    return h.send_json({"ok": True})


def act_settings(h, data, user):
    return h.send_json({"ok": True, **h.accounts.set_settings(user, data)})


def act_delete_me(h, data, user):
    h.accounts.delete_me(user, word(data, "password"))
    return h.send_json({"ok": True}, cookie=h.cookie(None))


def act_inbox(h, data, user, what):
    """Messages read (or unread again: "unread": true) or deleted: one ("id"), several ("ids"), or all (read: all; delete: the read ones)."""
    which = data["ids"] if isinstance(data.get("ids"), list) else data["id"] if isinstance(data.get("id"), int) else None
    if what == "read":
        h.accounts.read_messages(user, which, data.get("unread") is True)
    else:
        h.accounts.delete_messages(user, which)
    return h.send_json({"ok": True})


def act_decide(h, data, user):
    """Approve or turn down; approved, it can be started at once (the approval stands also when the start fails)."""
    h.accounts.decide(user, data.get("id"), data.get("approve"), data.get("note", ""))
    told = None
    if data.get("approve") and data.get("start") in ("now", "queue"):
        try:
            h.start_request(user, data["id"], data["start"])
        except AccountError as error:
            told = f"Approved, but not started: {error}"
    return h.send_json({"ok": True, "told": told})


def act_ratings_set(h, data, user):
    h.ratings.rate(user, data.get("capture"), data.get("stars"), data.get("note", ""), h.capture_names() - h.gone_for(user))
    return h.send_json(h.ratings.of(data["capture"], user))


def act_hidden_set(h, data, user):
    everyone = data.get("everyone", False)
    h.hides.set(user, data.get("capture"), data.get("hide"), everyone, data.get("reason", ""), h.capture_names() - h.gone_for(user))
    if everyone is True:
        h.accounts.note(user["name"], "hide for everyone" if data.get("hide") is True else "show again for everyone", f"{data.get('capture')}: {data.get('reason', '')}".rstrip(": "))
    return h.send_json(h.hides.lists(user, h.gone_for(user)))


def act_featured(h, data, user, what):
    if what == "set":
        h.featured.set(user, data.get("capture"), data.get("on"), data.get("note", ""), h.capture_names() - h.gone_for(user))
        h.accounts.note(user["name"], "feature" if data.get("on") is True else "unfeature", str(data.get("capture")))
    else:
        h.featured.order(user, data.get("captures"))
    return h.send_json({"featured": h.featured.list(user, h.gone_for(user)), "may": True})


def act_favourites_set(h, data, user):
    known = h.capture_names() - h.gone_for(user)
    names = [c for c in data.get("captures", []) if c in known] if isinstance(data.get("captures"), list) else data.get("captures")
    return h.send_json({"ok": True, "id": h.accounts.favourites(user, names, data.get("on") is True)})


def act_places_add(h, data, user):
    """One place, or several (an import: {"places": [...]})."""
    many = data.get("places")
    ids = h.places.add_many(user, many, h.seen_here(user)) if many is not None else h.places.add(user, data, h.seen_here(user))
    return h.send_json({"id": ids})


def act_places_change(h, data, user):
    h.places.change(user, data, h.seen_here(user))
    return h.send_json({"ok": True})


def act_places_delete(h, data, user):
    h.places.delete(user, data.get("id"))
    return h.send_json({"ok": True})


def act_process(h, data, user):
    return h.send_json(h.process_directly(user, data))


def act_queue_again(h, data, user):
    """Failed captures processed again, as new requests queued at once: one per request they were last in (with its setup, methods
    and options), and one with the default setup for those in no request. Also while that request still runs. georeferencing
    (auto, indirect, direct): for all of them instead of their request's."""
    if "queue" not in user["permissions"]:
        raise AccountError("managing the queue needs the permission queue")
    names = data.get("captures")
    if not isinstance(names, list) or not names or len(names) > 2000 or not all(isinstance(n, str) and re.fullmatch(r"[A-Za-z0-9_.-]{3,120}", n) for n in names):
        raise AccountError("captures: a list of capture names")
    georef = data.get("georeferencing")                   # None: each request's own
    if georef is not None and georef not in GEOREFERENCING:
        raise AccountError("georeferencing: " + ", ".join(GEOREFERENCING))
    latest, groups = _latest_requests(h, names), {}
    for name in dict.fromkeys(names):
        q = latest.get(name)
        groups.setdefault(q["id"] if q else None, []).append(name)
    out = []
    for rid, group in groups.items():
        q = latest[group[0]] if rid else None
        sats = {str(x).split(" ")[0]: str(x) for x in (q["data"].get("captures", []) if q else [])}
        def entry(n):
            if n in sats:
                return sats[n]
            sat = failures._satellite(h.runs.capture_folder(n), {})
            if not sat:
                raise AccountError(f"{n}: its satellite is not known")
            return f"{n} {sat}"
        base = {k: v for k, v in q["data"].items() if k not in ("captures", "reason")} if q else {"profile": h.accounts.default_setup()}
        if georef is not None:                                # this retry's own georeferencing instead of the request's
            base = {**{k: v for k, v in base.items() if k != "georeferencing"}, **{"georeferencing": georef}}
        wanted = {**base, "captures": [entry(n) for n in group], "reason": f"Again, failed captures{f' of request {rid}' if rid else ''}"}
        try:
            r = h.process_directly(user, {"data": wanted, "mode": "queue"})
            out.append({"from": rid, "captures": len(group), **r})
        except AccountError as error:
            out.append({"from": rid, "captures": len(group), "error": str(error)})
    return h.send_json({"made": out})


def act_requests_start(h, data, user):
    h.start_request(user, data.get("id"), word(data, "mode"), data.get("over") is True)
    return h.send_json({"ok": True})


def act_requests_cancel(h, data, user):
    """Out of the queue while it waits: who starts it, or its own person."""
    a = h.accounts
    request = a.request(data.get("id"))
    if not (a.may_start(user, request) or request["user"] == user["name"] or "queue" in user["permissions"]):
        raise AccountError("you may not do this")
    h.runs.cancel(data["id"], user["name"])
    a.note(user["name"], "cancel", str(data["id"]))
    h.runs.follow()
    return h.send_json({"ok": True})


def act_requests_edit(h, data, user):
    a = h.accounts
    a.edit_request(user, data.get("id"), h.with_setup(user, data.get("data"), a.request(data.get("id"))), known_captures(h.reports))
    return h.send_json({"ok": True})


def act_requests_withdraw(h, data, user):
    h.accounts.withdraw_request(user, data.get("id") if isinstance(data.get("id"), int) else -1)
    return h.send_json({"ok": True})


def act_requests_hide(h, data, user):
    """Finished ones out of a list (own, or staff: Processing requests)."""
    return h.send_json({"changed": h.accounts.hide_requests(user, data.get("ids"), data.get("hide", True) is not False, bool(data.get("staff")))})


def act_requests_delete(h, data, user):
    h.accounts.delete_request(user, data.get("id"))
    return h.send_json({"ok": True})


OPEN_ACTIONS = {"login": act_login, "login/key": act_login_key, "join": act_join, "logout": act_logout, "ask_account": act_ask_account, "forgot": act_forgot,
                "reset": act_reset, "verify": act_verify, "signin/ask": act_signin_ask, "signin": act_signin}     # also without an account
ACTIONS = {"password": act_password, "orders": act_orders, "orders/delete": act_orders_delete, "orders/place": act_orders_place, "orders/key": act_orders_key,
           "requests": act_requests, "requests/withdraw": act_requests_withdraw, "requests/delete": act_requests_delete, "seen": act_seen, "decide": act_decide,
           "inbox/read": lambda h, d, u: act_inbox(h, d, u, "read"), "inbox/delete": lambda h, d, u: act_inbox(h, d, u, "delete"),
           "profile": act_profile, "settings": act_settings, "delete_me": act_delete_me, "sets/add": act_sets_add,
           "sets/change": lambda h, d, u: act_sets(h, d, u, "change"), "sets/items": lambda h, d, u: act_sets(h, d, u, "items"),
           "sets/share": lambda h, d, u: act_sets(h, d, u, "share"), "sets/delete": act_sets_delete, "requests/start": act_requests_start,
           "requests/cancel": act_requests_cancel, "requests/edit": act_requests_edit, "process": act_process, "places/add": act_places_add,
           "places/change": act_places_change, "places/delete": act_places_delete, "ratings/set": act_ratings_set, "favourites/set": act_favourites_set,
           "hidden/set": act_hidden_set, "featured/set": lambda h, d, u: act_featured(h, d, u, "set"), "featured/order": lambda h, d, u: act_featured(h, d, u, "order"),
           "setup/check": act_setup_check, "setup/save": lambda h, d, u: act_setup(h, d, u, "save"), "setup/change": lambda h, d, u: act_setup(h, d, u, "change"),
           "setup/delete": lambda h, d, u: act_setup(h, d, u, "delete"), "requests/priority": act_requests_priority, "requests/hide": act_requests_hide,
           "queue": act_queue, "queue/again": act_queue_again, "validation/again": act_validation_again}                                                                                       # signed in


def act(h: Handler, raw: bytes) -> Response:
    """One action: checked to come from this site's pages as JSON, then done (AccountError: a 400 with its reason)."""
    action = h.path.removeprefix("/api/")
    origin, host = h.headers.get("Origin"), h.headers.get("Host")
    if origin is None or urlsplit(origin).netloc != host or not h.headers.get("Content-Type", "").startswith("application/json"):
        return h.send_json({"error": "not from this site"}, 403)
    try:
        data = json.loads(raw or b"{}")
        if not isinstance(data, dict):
            raise ValueError
    except ValueError:
        return h.send_json({"error": "not JSON"}, 400)
    user = h.user()
    try:
        if action in OPEN_ACTIONS:
            answer = OPEN_ACTIONS[action](h, data, user)
        elif action.startswith("admin/"):
            answer = act_admin(h, data, user, action.removeprefix("admin/"))
        elif action not in ACTIONS:
            return h.send_json({"error": "no such action"}, 404)
        elif user is None:
            return h.sign_in_first()
        else:
            answer = ACTIONS[action](h, data, user)
        h.record(action, user, data)
        return answer
    except AccountError as error:
        if action == "login":
            h.record("failed sign-in", next(({"name": u["name"]} for u in h.accounts.users() if u["name"].lower() == word(data, "name").strip().lower()), {"name": "(unknown name)"}), {})
        return h.send_json({"error": str(error), **({"over": True} if isinstance(error, OverAllocation) else {})}, 400)


async def post(request: Request) -> Response:
    """The body read here (at most MAX_POST bytes), the action in a worker thread."""
    h = Handler(request.app.state.portal, request)
    try:
        length = int(request.headers.get("Content-Length") or 0)
    except ValueError:
        length = -1
    if not 0 <= length <= MAX_POST:
        return _closing(h.send_json({"error": "too large"}, 413))
    raw = b""
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > MAX_POST:
            return _closing(h.send_json({"error": "too large"}, 413))
    return await run_in_threadpool(act, h, raw)


def _closing(r: Response) -> Response:
    r.headers["connection"] = "close"
    return r


def endpoint(route):
    """A route function as Starlette's endpoint: run in a worker thread, with this request's Handler."""
    def run(request: Request) -> Response:
        return route(Handler(request.app.state.portal, request))
    run.__name__ = route.__name__
    return run


class SecurityHeaders:
    """The security headers on every answer, errors too (portal.common.security)."""

    HEADERS = [(k.lower().encode(), v.encode()) for k, v in security.HEADERS]

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def with_headers(message):
            if message["type"] == "http.response.start":
                message = {**message, "headers": [*message.get("headers", []), *self.HEADERS]}
            await send(message)
        await self.app(scope, receive, with_headers)


def make_app(portal: Portal):
    @asynccontextmanager
    async def lifespan(app):
        anyio.to_thread.current_default_thread_limiter().total_tokens = THREADS
        yield
    routes = [Route(path, endpoint(fn), methods=["GET", "HEAD"]) for path, fn in GETS]
    routes.append(Route("/{path:path}", post, methods=["POST"]))
    app = Starlette(routes=routes, lifespan=lifespan)
    app.state.portal = portal
    return SecurityHeaders(app)


class _Uvicorn(uvicorn.Server):
    def handle_exit(self, sig, frame) -> None:
        """SIGTERM or Ctrl+C: end after the requests being answered, then return (uvicorn would raise the signal again
        at the end, which ends the process before it removes its pid file)."""
        super().handle_exit(sig, frame)
        self._captured_signals.clear()


class Server:
    """uvicorn on a socket bound here (port 0: any free one, known before it serves), with what the tests and main use:
    serve_forever (blocks; SIGTERM and Ctrl+C end it when it runs in the main thread), shutdown (from another thread),
    server_close, server_address."""

    def __init__(self, portal: Portal, host: str, port: int):
        self.portal = portal
        self.socket = socket.socket(socket.AF_INET6 if ":" in host else socket.AF_INET, socket.SOCK_STREAM)
        self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.socket.bind((host, port))
        self.socket.listen(128)
        self.server_address = self.socket.getsockname()[:2]
        self.uvicorn = _Uvicorn(uvicorn.Config(make_app(portal), log_level="warning", access_log=False, proxy_headers=False, server_header=False,
                                                     timeout_keep_alive=150, timeout_graceful_shutdown=10))
        self.ended = threading.Event()

    def serve_forever(self) -> None:
        try:
            self.uvicorn.run(sockets=[self.socket])
        finally:
            self.ended.set()

    def shutdown(self) -> None:
        self.uvicorn.should_exit = True
        self.ended.wait(30)

    def server_close(self) -> None:
        self.socket.close()


def byte_range(header: str, size: int):
    """(start, end, status) of a Range header (200 and the whole file without one); None when it cannot be met (416)."""
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", header or "")
    if not (match and (match[1] or match[2])):
        return 0, size - 1, 200
    start = int(match[1]) if match[1] else max(0, size - int(match[2]))
    end = min(int(match[2]), size - 1) if match[1] and match[2] else size - 1
    return None if start > end else (start, end, 206)


def cache_for(path: Path, parts: list) -> str:
    return "max-age=3600" if "vendor" in parts or path.suffix in (".webp", ".png") else "no-cache"


COMPRESS = {".json", ".js", ".css", ".html", ".svg", ".txt", ".geojson", ".csv"}
_ZIPPED: dict = {}                                                   # (path, mtime, size) -> gzip bytes
_ZIPPED_LOCK = threading.Lock()
_ZIPPED_MAX = 256 << 20                                              # all copies together at most


def gzipped(path: Path, st) -> bytes:
    """The file gzip-compressed, made once per version of it (two requests at once may both make it: harmless)."""
    key = (str(path), st.st_mtime_ns, st.st_size)
    with _ZIPPED_LOCK:
        data = _ZIPPED.get(key)
    if data is None:
        data = gzip.compress(path.read_bytes(), 6, mtime=0)
        with _ZIPPED_LOCK:
            for old in [k for k in _ZIPPED if k[0] == key[0]]:      # the file's older versions
                del _ZIPPED[old]
            while _ZIPPED and sum(len(v) for v in _ZIPPED.values()) + len(data) > _ZIPPED_MAX:
                del _ZIPPED[next(iter(_ZIPPED))]                     # the oldest first
            _ZIPPED[key] = data
    return data


def make_server(catalog: Path, host: str = "127.0.0.1", port: int = 8123, reports: Path | None = None,
                accounts: Path | None = None, require_login: bool = False, secure: bool = False, tree: Path | None = None, visitors: str = "order",
                email_signin=(), proxy_files: bool = False) -> Server:
    portal = Portal(catalog, reports, accounts, require_login, secure, tree, visitors, email_signin, proxy_files)
    server = Server(portal, host, port)
    people = portal.accounts
    if not people.site:                                                # links in mails saved as files (no HYPSO_PORTAL_URL): this server
        people.site = f"http://{'localhost' if host in ('127.0.0.1', '::1') else host}:{server.server_address[1]}"
    return server


def inner_folders(catalog: Path, reports: Path) -> tuple:
    """The folders Caddy may send files from when this server says so (``portal.caddy`` writes the same ones)."""
    catalog, reports = Path(catalog).expanduser(), Path(reports).expanduser()
    return tuple((name, folder) for name, folder in (("library", reports.parent / "library"), ("catalog", catalog), ("reports", reports), ("site", SITE)))


def restart_on_change() -> None:
    here = Path(__file__).resolve().parents[1]                         # all of portal/: web, common, build
    stamp = lambda: {p: p.stat().st_mtime for p in here.rglob("*.py")}  # noqa: E731
    first = stamp()
    while True:
        time.sleep(1)
        try:
            changed = stamp() != first
        except OSError:
            continue
        if changed:
            time.sleep(0.5)
            os.execv(sys.executable, [sys.executable, "-m", "portal.serve", *sys.argv[1:]])


def pid_file(accounts: Path, port: int) -> Path:
    """Where a running server writes its process id: next to the accounts database, one file per port."""
    return accounts.expanduser().parent / f"serve-{port}.pid"


def running(pid_path: Path) -> int | None:
    """The process id of the server that wrote pid_path, if it still runs (and is a portal server, not a reused id)."""
    try:
        pid = int(pid_path.read_text().split()[0])
        cmdline = Path(f"/proc/{pid}/cmdline").read_bytes().split(b"\0")
    except (OSError, ValueError, IndexError):
        return None
    return pid if b"portal.serve" in cmdline else None


def stop(pid_path: Path, port: int, wait: float = 15) -> int:
    import signal
    pid = running(pid_path)
    if pid is None:
        pid_path.unlink(missing_ok=True)
        print(f"no portal server found on port {port} (no {pid_path}, or its process has ended); one started by an older "
              f"version has no such file: stop it with  fuser -k {port}/tcp", file=sys.stderr)
        return 1
    os.kill(pid, signal.SIGTERM)
    end = time.monotonic() + wait
    while time.monotonic() < end:
        if running(pid_path) != pid:
            print(f"stopped the portal server on port {port} (pid {pid})")
            return 0
        time.sleep(0.2)
    print(f"the server (pid {pid}) has not ended after {wait:.0f} s; end it with  kill -9 {pid}", file=sys.stderr)
    return 1


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--host", default=os.environ.get("HYPSO_PORTAL_HOST") or "127.0.0.1", help="default: $HYPSO_PORTAL_HOST, else this machine only")
    parser.add_argument("--port", type=int, default=int(os.environ.get("HYPSO_PORTAL_PORT") or 8123), help="default: $HYPSO_PORTAL_PORT, else 8123")
    parser.add_argument("--accounts", type=Path, default=config.accounts())
    parser.add_argument("--require-login", action="store_true", help="nothing is shown without an account")
    parser.add_argument("--visitors", choices=("view", "download", "order"), default="order", help="what is possible without an account (requests never are)")
    parser.add_argument("--behind-https", action="store_true", help="a proxy in front of this serves https")
    parser.add_argument("--behind-caddy", action="store_true", default=os.environ.get("HYPSO_PORTAL_CADDY") == "1",
                        help="Caddy in front (python -m portal.caddy): it sends the files this server has checked, and its X-Forwarded-For is trusted (default: $HYPSO_PORTAL_CADDY=1)")
    parser.add_argument("--email-signin", default=os.environ.get("HYPSO_EMAIL_SIGNIN", ""), metavar="DOMAINS",
                        help="sign in with a link mailed to an address of these domains, e.g. ntnu.no,stud.ntnu.no; the first sign-in makes a member account (default: $HYPSO_EMAIL_SIGNIN)")
    parser.add_argument("--reload", action="store_true", help="start again when the server's code changes (development)")
    what = parser.add_mutually_exclusive_group()
    what.add_argument("--stop", action="store_true", help="stop the server running on --port (started with the same --accounts) and wait for it to end")
    what.add_argument("--status", action="store_true", help="say whether a server runs on --port, and its process id")
    args = parser.parse_args(argv)
    pid_path = pid_file(args.accounts, args.port)
    if args.stop:
        return stop(pid_path, args.port)
    if args.status:
        pid = running(pid_path)
        print(f"running on port {args.port}, pid {pid}" if pid else f"not running on port {args.port} (as far as {pid_path} tells)")
        return 0 if pid else 1
    if args.host not in ("127.0.0.1", "localhost", "::1") and not args.behind_https:
        parser.error("--host for other machines needs --behind-https (passwords must not cross the network in the clear)")
    server = make_server(args.catalog, args.host, args.port, args.reports, args.accounts, args.require_login, args.behind_https, visitors=args.visitors,
                         email_signin=[d for d in args.email_signin.split(",") if d.strip()], proxy_files=args.behind_caddy)
    print(f"http://{args.host}:{args.port}  (catalog {args.catalog.expanduser()}; Ctrl+C stops)", flush=True)
    if args.reload:
        threading.Thread(target=restart_on_change, daemon=True).start()
    root = Path(args.reports or config.reports()).expanduser().parent      # the captures' steps read before the first admin asks (TODO 149)
    threading.Thread(target=lambda: logs.steps(root), daemon=True).start()
    pid_path.parent.mkdir(parents=True, exist_ok=True)
    pid_path.write_text(f"{os.getpid()}\n")
    try:                                         # --stop sends SIGTERM: uvicorn finishes the requests being answered, then ends
        server.serve_forever()
    finally:
        server.server_close()
        if running(pid_path) == os.getpid():
            pid_path.unlink(missing_ok=True)
    print("stopped")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
