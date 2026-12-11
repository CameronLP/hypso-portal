"""Serve the website: ``python -m portal.serve --catalog ~/HYPSO/catalog``.

Routes: ``/`` the site; ``/catalog/<file>.json`` the catalog's JSON; ``/files/<dataset>/<capture>/<file>`` a file that
the catalog lists for that capture; ``/reports/<dataset>/<capture>/<file>`` its analysis (``page.json``
and figures, made by ``python -m portal.reports``); ``/reports/available.json`` which
captures have a report; ``/swaths/<dataset>/<capture>/<product>.webp`` their RGBs as recorded (``portal.swaths``). Nothing else on the disk can be reached: the file's place comes from the catalog,
never from the address. Only this machine can connect unless ``--host`` says otherwise.

The server starts nothing itself: rescans and requests go to the worker (``python -m portal.worker``, see portal.common.outbox),
which also does the background work (following requests, watched places, clean-up).

Accounts (``portal.accounts``): ``/api/...``. Looking needs no account unless ``--require-login``. Another ``--host`` than this
machine needs ``--behind-https``: passwords and sessions must not cross a network in the clear.
"""
from __future__ import annotations

import argparse
import gzip
import json
import mimetypes
import os
import re
import signal
import sqlite3
import sys
import threading
import time
from http.cookies import CookieError, SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit

from portal.web.accounts import ASKABLE, CAPTURE, PERMISSIONS, AccountError, Accounts, check_request, level
from portal.web.own_places import OwnPlaces
from portal.web.hides import Hides
from portal.web.ratings import Ratings
from portal.web.featured import Featured, may_feature
from portal.web.popular import Popular
from portal.web.usage import KINDS, SETTINGS, OverAllocation, Usage
from portal.common import config, mail, security
from portal.common.servers import SERVERS
from portal.web import logs
from portal.web.admin import Jobs, queue_info, system
from portal.common.previews import preview
from portal.common.catalog import catalog_datasets, footprints, load_json
from portal.common.paths import MARKER, report_dir
from portal.web.runs import Runs
from portal.web.setup import check_priority

SITE = config.CODE / "site"
SEES_QUEUE = {"request", "process", "process_now", "start_processing", "approve_processing", "admin"}    # who sees the Processing queue page


def site_version() -> str:
    """When the page's own files last changed: an open page that sees another value offers to reload (a single page never
    loads its script and styles again by itself)."""
    try:
        return str(max(int(p.stat().st_mtime) for p in [*(SITE / f for f in ("index.html", "app.js", "style.css", "theme.js")), *(SITE / "js").glob("*.js")]))
    except OSError:
        return ""
CATALOG_FILES = ("captures.json", "datasets.json", "footprints.json")
REPORT_FILE = re.compile(r"[a-z_]+\.json")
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
        return [x for x in value if x.split("/", 1)[0] not in hidden]
    if isinstance(value, dict) and isinstance(value.get("captures"), dict):        # facts, places, renders, swaths, ...
        return {**value, "captures": {k: v for k, v in value["captures"].items() if k not in gone}}
    return value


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
    """``dataset/capture`` of every catalogued capture that has a report."""
    db = sqlite3.connect(f"file:{catalog / 'catalog.sqlite'}?mode=ro", uri=True)
    rows = db.execute("SELECT dataset, capture, folder FROM dataset_captures ORDER BY dataset, capture").fetchall()
    db.close()
    made = {p.parent for p in reports.glob(f"*/*/{MARKER}")}
    return [f"{d}/{c}" for d, c, folder in rows if report_dir(reports, folder, c) in made]


def known_captures(reports: Path):
    """known(satellite, name) from the list of portal.server_captures; None without a list (nothing is checked then)."""
    try:
        lists = {k: set(v) for k, v in json.loads((reports / "server_captures.json").read_text())["captures"].items()}
    except (OSError, ValueError, KeyError):
        return None
    return lambda satellite, name: name in lists.get(satellite, ())


class Handler(SimpleHTTPRequestHandler):
    catalog: Path
    reports: Path
    accounts: Accounts
    jobs: Jobs
    runs: Runs
    root: Path
    require_login: bool = False
    visitors: str = "order"
    secure: bool = False
    proxy_files: bool = False                                       # behind Caddy: checked files are sent by it (X-Accel-Redirect)
    inner: tuple = ()                                               # (name, folder) that Caddy serves under /_internal/<name>/
    protocol_version = "HTTP/1.1"

    def do_HEAD(self):
        self.respond(body=False)

    def do_GET(self):
        self.respond(body=True)

    def respond(self, body: bool):
        parts = [unquote(p) for p in urlsplit(self.path).path.split("/") if p]
        path = None
        if parts == ["api", "health"]:                                   # for a proxy or a container: is it up, can it read
            ok = {"catalog": (self.catalog / "captures.json").is_file(), "accounts": self.accounts.healthy()}
            self.send_json({"ok": all(ok.values()), **ok}, body, 200 if all(ok.values()) else 503)
            return
        if parts == ["api", "me"]:
            user = self.user()
            self.send_json({"user": user and {"name": user["name"], "role": user["role"], "permissions": user["permissions"], "approves": user["approves"], "publishes": user["publishes"], "starts": user["starts"], **self.accounts.counts(user),
                                             **({"servers": SERVERS} if user["role"] == "admin" or "servers" in user["permissions"] else {})},
                            "required": self.require_login, "needs_email": self.accounts.needs_email(user), "may": self.may(user), "limits": self.accounts.order_limits(user), "asking": self.accounts.asking(), "scripts": bool(self.accounts.option("scripts")), "metered": self.usage.limited(),
                            "email_signin": list(self.accounts.signin_domains), "mail": self.mail_sent(), "banner": self.accounts.banner(), "site": site_version()}, body)
            return
        if parts[:2] == ["api", "admin"]:
            user = self.user()
            if not user or user["role"] != "admin":
                self.send_json({"error": "only admins"}, body, 403 if user else 401)
            elif parts == ["api", "admin"]:
                a = self.accounts
                self.send_json({"datasets_shown": a.datasets_shown(catalog_datasets(self.catalog)), "users": a.users(), "permissions": PERMISSIONS, "askable": ASKABLE, "limits": a.order_defaults(), "asking": a.asking(), "options": a.options(), "account_requests": a.account_requests(), "jobs": self.jobs.view(), "audit": a.audit(),
                                "system": system(self.root, self.catalog, self.reports), "mail": self.mail_state(user), "runs_cleared": a.runs_cleared(), "banner": a.banner(), "default_setup": a.default_setup()}, body)
            elif parts == ["api", "admin", "usage"]:
                u = self.usage
                self.send_json({"settings": u.settings(), "people": u.people(), "lines": u.lines(limit=5000), "kinds": KINDS, "limits": SETTINGS}, body)
            elif parts[:3] == ["api", "admin", "logs"] and len(parts) == 4 and parts[3] in ("steps", "jobs", "actions"):
                self.send_json(self.accounts.audit(10000) if parts[3] == "actions" else getattr(logs, parts[3])(self.root)[:20000], body)   # the newest; the rest stays in the files
            elif parts[:3] == ["api", "admin", "log"] and len(parts) == 5 and (text := logs.read(self.root, parts[3], parts[4])) is not None:
                self.send_json({"text": text}, body)
            else:
                self.send_json({"error": "no such page"}, body, 404)
            return
        if parts[:2] == ["api", "ratings"] and len(parts) in (2, 3):         # ratings of everyone (averages), one's own and one's favourites
            user = self.user()
            if self.require_login and not user:
                self.send_json({"error": "sign in first"}, body, 401)
                return
            gone = self.gone_for(user)
            if len(parts) == 3:
                if parts[2] in gone or parts[2] not in self.capture_names():
                    self.send_json({"error": "no such capture"}, body, 404)
                else:
                    self.send_json(self.ratings.of(parts[2], user), body)
                return
            mine = self.ratings.mine(user) if user else {}
            self.send_json({"ratings": self.ratings.summary(gone), "mine": {k: v for k, v in mine.items() if k not in gone}}, body)
            return
        if parts == ["api", "featured"]:                                 # the front page's featured captures, in order
            user = self.user()
            if self.require_login and not user:
                self.send_json({"error": "sign in first"}, body, 401)
            else:
                self.send_json({"featured": self.featured.list(user, self.gone_for(user)), "may": may_feature(user)}, body)
            return
        if parts == ["api", "popular"]:                                  # the front page's Popular: counts only, never who
            user = self.user()
            if self.require_login and not user:
                self.send_json({"error": "sign in first"}, body, 401)
            else:
                self.send_json({"popular": self.popular.list(self.gone_for(user))}, body)
            return
        if parts == ["api", "hidden"]:                                   # captures hidden as bad quality: for everyone, and one's own
            user = self.user()
            if self.require_login and not user:
                self.send_json({"error": "sign in first"}, body, 401)
            else:
                self.send_json(self.hides.lists(user, self.gone_for(user)), body)
            return
        if parts == ["api", "places"]:
            user = self.user()
            if not user:
                self.send_json({"error": "sign in first"}, body, 401)
            else:
                self.send_json({"places": self.places.list(user)}, body)
            return
        if parts == ["api", "usage"]:
            user = self.user()
            if not user:
                self.send_json({"error": "sign in first"}, body, 401)
            else:
                u = self.usage
                self.send_json({**u.allowance(user), "lines": u.lines(user["name"], limit=200), "kinds": KINDS}, body)
            return
        if parts == ["api", "sets"]:
            user = self.user()
            blocked = self.require_login and not user
            self.send_json({"error": "sign in first"} if blocked else self.accounts.sets(user), body, 401 if blocked else 200)
            return
        if parts == ["api", "queue"]:                                    # the queue's state, for who manages it
            user = self.user()
            perms = set(user["permissions"]) if user else set()
            if "queue" in perms:
                self.send_json({**self.queue_view(), "manage": True, **({"request_workers": self.accounts.option("request_workers")} if user["role"] == "admin" else {})}, body)   # kept in step: request_workers (2026-12-10)
            elif perms & SEES_QUEUE:
                self.send_json(self.queue_public(user), body)
            else:
                self.send_json({"error": "You do not have permission to see the processing queue: it needs a permission to request or run processing." if user else "sign in first"}, body, 403 if user else 401)
            return
        if parts[:2] == ["api", "requests"] and len(parts) == 4 and parts[3] == "log" and parts[2].isdigit():   # a request's run log
            user = self.user()
            try:
                request = self.accounts.request(int(parts[2])) if user else None
            except AccountError:
                request = None
            if not user or request is None or not (request["user"] == user["name"] or {"queue", "start_processing"} & set(user["permissions"])):
                self.send_json({"error": "no such request of yours" if user else "sign in first"}, body, 404 if user else 401)
                return
            self.send_json({"id": request["id"], "status": request["status"], "log": self.runs.log_tail(request["id"])}, body)
            return
        if parts[:3] == ["api", "requests", "of"] and len(parts) == 4:   # the processing requests a capture was in (its page links them)
            user = self.user()
            if not user:
                self.send_json({"error": "sign in first"}, body, 401)
                return
            if not re.fullmatch(r"[A-Za-z0-9_.-]{1,200}", parts[3]):
                self.send_json({"error": "no such capture"}, body, 400)
                return
            staff = user["role"] == "admin" or bool({"queue", "start_processing", "approve_processing"} & set(user["permissions"]))
            mine = [{"id": r["id"], "status": r["status"], "created": r["created"], "methods": r["data"].get("methods", []), "pages": bool(r["data"].get("pages")),
                     **({"user": r["user"]} if staff else {}), "own": r["user"] == user["name"]}
                    for r in self.accounts.requests(None if staff else user)
                    if r["kind"] == "processing" and any(str(c).split(" ")[0] == parts[3] for c in r["data"].get("captures", []))]
            self.send_json({"capture": parts[3], "requests": mine[:50]}, body)
            return
        if parts == ["api", "requests", "open"]:                  # the captures in open processing requests (Capture processing marks them)
            user = self.user()
            if not user:
                self.send_json({"error": "sign in first"}, body, 401)
                return
            staff = user["role"] == "admin" or bool({"queue", "start_processing", "approve_processing"} & set(user["permissions"]))
            out: dict[str, dict] = {}
            for r in self.accounts.requests():
                if r["kind"] != "processing" or r["status"] not in ("new", "accepted", "queued", "running"):
                    continue
                own = r["user"] == user["name"]
                progress = self.runs.progress(r["id"]) if r["status"] in ("queued", "running") else {}
                for c in r["data"].get("captures", []):
                    name = str(c).split(" ")[0]
                    state = progress.get(name) or ("waiting" if r["status"] in ("queued", "running") else r["status"])
                    if state == "done" or (name in out and out[name].get("own") and not own):
                        continue
                    out[name] = {"status": r["status"], "state": state, "own": own, **({"id": r["id"]} if own or staff else {})}
            self.send_json({"captures": out}, body)
            return
        if parts[:3] == ["api", "queue", "file"] and len(parts) == 5:   # one job's files, as one text file to download
            user = self.user()
            if not (user and "queue" in user["permissions"]):
                self.send_json({"error": "You do not have permission to see the processing queue." if user else "sign in first"}, body, 403 if user else 401)
                return
            try:
                text = self.job_files(parts[3], parts[4])
            except AccountError as error:
                self.send_json({"error": str(error)}, body, 404)
                return
            self.send_download(parts[4].removesuffix(".job") + ".txt", text, body)
            return
        if parts == ["api", "setup"]:                                    # the Processing setup's options (hypso-workflow)
            user = self.user()
            if not user:
                self.send_json({"error": "sign in first"}, body, 401)
                return
            try:
                options = self.runs.setup.options()
            except AccountError as error:
                self.send_json({"error": str(error)}, body, 503)
                return
            perms = user["permissions"]
            self.send_json({"options": options, "default_setup": self.accounts.default_setup(),
                            "may": {"save": "setups" in perms, "urgent": "process_now" in perms,
                                    **{k: k in perms for k in ("reprocess", "experimental", "request", "process", "process_now", "choose_setup")}}}, body)
            return
        if parts == ["api", "setups"]:                                   # the processing setups (profiles), for everyone signed in
            user = self.user()
            if not user:
                self.send_json({"error": "sign in first"}, body, 401)
                return
            self.send_json({"profiles": self.runs.setup.profiles(), "may": "setups" in user["permissions"]}, body)
            return
        if parts == ["api", "decide"]:
            user = self.user()
            allowed = bool(user and (user["approves"] or user["role"] == "admin"))
            self.send_json(self.runs.with_progress(self.accounts.to_decide(user), raw=True) if allowed else {"error": "only approvers"}, body, 200 if allowed else 403 if user else 401)
            return
        if parts in (["api", "orders"], ["api", "requests"], ["api", "inbox"], ["api", "profile"], ["api", "my_data"]):
            user = self.user()
            self.send_json((self.runs.with_progress if parts[1] == "requests" else list if parts[1] != "profile" and parts[1] != "my_data" else dict)(getattr(self.accounts, parts[1])(user)) if user else {"error": "sign in first"}, body, 200 if user else 401)
            return
        if self.require_login and parts and parts[0] not in OPEN_FOLDERS and parts[0] not in OPEN and not self.user() and not self.key_opens(parts):
            self.send_json({"error": "sign in first"}, body, 401)
            return
        # datasets shown to admins only (until an admin shows them): for everyone else the dataset is not in the list of
        # datasets (like a private playlist); its captures, pictures, reports and files are there for everyone as usual
        if parts == ["catalog", "datasets.json"]:
            hidden = self.accounts.hidden_datasets(self.user(), catalog_datasets(self.catalog))
            if hidden and (self.catalog / "datasets.json").is_file():
                self.send_json(without_hidden("datasets.json", load_json(self.catalog / "datasets.json"), hidden, set()), body)
                return
        if parts[:1] == ["catalog"] and len(parts) == 2 and parts[1] in CATALOG_FILES:
            path = self.catalog / parts[1]
        elif parts[:1] == ["files"] and len(parts) >= 4:
            path = find_file(self.catalog, parts[1], parts[2], "/".join(parts[3:]))
        elif parts[:2] == ["api", "preview"] and len(parts) == 5:                # a capture on the servers: for people who may request
            user = self.user()
            if not user:
                self.send_json({"error": "sign in first"}, body, 401)
                return
            path = preview(self.reports, parts[2], parts[3], parts[4], known_captures(self.reports))
        elif parts == ["reports", "available.json"]:
            self.send_json(available_reports(self.catalog, self.reports), body)
            return
        elif len(parts) == 2 and parts[0] == "reports" and REPORT_FILE.fullmatch(parts[1]):
            path = self.reports / parts[1]
        elif parts[:1] == ["swaths"] and len(parts) == 4:
            path = find_report(self.catalog, self.reports / "swaths", parts[1], parts[2], parts[3])
        elif parts[:1] == ["reports"] and len(parts) >= 4:
            path = find_report(self.catalog, self.reports, parts[1], parts[2], "/".join(parts[3:]))
        elif not parts:
            path = SITE / "index.html"
        elif parts[0] not in ("catalog", "files", "reports", "swaths", "api") and ".." not in parts:
            path = (SITE / Path(*parts)).resolve()
            path = path if path.is_relative_to(SITE) else None
        if path is None or not path.is_file():
            self.send_error(404)
            return
        # view only: pictures and pages, no data files
        if parts and ((parts[0] == "files" and not parts[3:4] == ["images"]) or (parts[0] in ("reports", "swaths") and path.suffix not in (".png", ".webp", ".jpg", ".svg", ".json", ".html"))) and self.may(self.user()) == "view" and not self.key_opens(parts):
            self.send_json({"error": "your account can view but not download"}, body, 403)
            return
        size = path.stat().st_size
        metered = parts[:1] == ["files"] and len(parts) >= 4 and parts[3:4] != ["images"]           # data files, not pictures
        payer = (self.user() or self.accounts.key_owner(self.headers.get("X-Download-Key"), parts[2])) if metered else None
        if metered and urlsplit(self.path).query == "check":      # the site asks first, when a download quota is set
            try:
                self.usage.check_download(payer, size)
                self.send_json({"ok": True, "size": size}, body)
            except AccountError as error:
                self.send_json({"error": str(error)}, body, 402)
            return
        if self.proxy_files and (inner := self.inner_url(path)):
            self.hand_over(inner, path, parts, body, metered, payer, size)
            return
        if not metered and not self.headers.get("Range"):           # the site's own files, catalog, reports, pictures: cached, compressed
            self.send_cached(path, parts, body)
            return
        span = byte_range(self.headers.get("Range", ""), size)      # downloads can go on after an interruption
        if span is None:
            self.send_error(416)
            return
        start, end, status = span
        if metered and body:
            try:
                self.usage.check_download(payer, end - start + 1)
            except AccountError as error:
                self.send_json({"error": str(error)}, body, 402)
                return
        self.send_response(status)
        self.send_header("Content-Type", mimetypes.guess_type(path.name)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", cache_for(path, parts))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        if path.suffix == ".nc":
            self.send_header("Content-Disposition", f'attachment; filename="{path.name}"')
        self.end_headers()
        if not body:
            return
        sent = 0
        try:
            with open(path, "rb") as f:
                f.seek(start)
                left = end - start + 1
                while left > 0 and (block := f.read(min(left, 1 << 20))):
                    self.wfile.write(block)
                    left -= len(block)
                    sent += len(block)
        finally:
            if metered and sent:                       # what went out, also when the download broke off
                try:
                    self.usage.charge_download(payer["name"] if payer else "(visitor)", "/".join(parts[1:]), parts[2], sent)
                except sqlite3.Error as error:
                    print(f"usage: {error}", file=sys.stderr)

    def inner_url(self, path: Path) -> str | None:
        """Where Caddy finds this file, under /_internal/<folder's name>/: only in the folders it was told of (never the
        accounts); None for any other file, which this server then sends itself."""
        for p in (path, path.resolve()):
            for name, folder in self.inner:
                for f in (folder, folder.resolve()):
                    if p.is_relative_to(f) and ".." not in p.relative_to(f).parts:
                        return f"/_internal/{name}/" + quote(p.relative_to(f).as_posix())
        return None

    def hand_over(self, inner: str, path: Path, parts: list, body: bool, metered: bool, payer, size: int) -> None:
        """Checked here, sent by Caddy (its file server: ranges, ETag, 304, gzip for text). A metered download is checked
        against the quota and charged now, for the bytes asked for (the whole file, or the range): Caddy cannot say how many
        went out, so a download that breaks off counts in full."""
        span = byte_range(self.headers.get("Range", ""), size)
        if metered and body and span is not None:
            start, end, _ = span
            try:
                self.usage.check_download(payer, end - start + 1)
            except AccountError as error:
                self.send_json({"error": str(error)}, body, 402)
                return
            try:
                self.usage.charge_download(payer["name"] if payer else "(visitor)", "/".join(parts[1:]), parts[2], end - start + 1)
            except sqlite3.Error as error:
                print(f"usage: {error}", file=sys.stderr)
        self.send_response(200)
        self.send_header("X-Accel-Redirect", inner)
        self.send_header("Cache-Control", cache_for(path, parts))
        if path.suffix == ".nc":
            self.send_header("Content-Disposition", f'attachment; filename="{path.name}"')
        self.send_header("Content-Length", "0")
        self.end_headers()

    # ---- accounts
    def token(self) -> str | None:
        try:
            morsel = SimpleCookie(self.headers.get("Cookie", "")).get("session")
        except CookieError:
            return None
        return morsel.value if morsel else None

    def user(self):
        return self.accounts.user(self.token())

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

    def do_POST(self):
        """/api/<action> with a JSON body; only from this site's own pages."""
        action = urlsplit(self.path).path.removeprefix("/api/")
        origin, host = self.headers.get("Origin"), self.headers.get("Host")
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = -1
        if not 0 <= length <= 1 << 20:
            self.close_connection = True
            self.send_json({"error": "too large"}, True, 413)
            return
        raw = self.rfile.read(length)
        if origin is None or urlsplit(origin).netloc != host or not self.headers.get("Content-Type", "").startswith("application/json"):
            self.send_json({"error": "not from this site"}, True, 403)
            return
        try:
            data = json.loads(raw or b"{}")
            if not isinstance(data, dict):
                raise ValueError
        except ValueError:
            self.send_json({"error": "not JSON"}, True, 400)
            return
        word = lambda k: data[k] if isinstance(data.get(k), str) else ""  # noqa: E731
        user, a = self.user(), self.accounts
        try:
            if action == "login":
                self.send_json({"ok": True}, True, cookie=self.cookie(a.login(word("name"), word("password"), self.address())))
            elif action == "join":
                self.send_json({"ok": True}, True, cookie=self.cookie(a.join(word("token"), word("password"))))
            elif action == "logout":
                if self.token():
                    a.logout(self.token(), bool(data.get("everywhere")))
                self.send_json({"ok": True}, True, cookie=self.cookie(None))
            elif action == "ask_account":
                a.ask_account(user, data, self.address())
                self.send_json({"ok": True}, True)
            elif action == "forgot":                                   # the same answer whether or not there is such an account
                a.forgot(word("who"), self.address())
                self.send_json({"ok": True}, True)
            elif action == "reset":
                self.send_json({"ok": True}, True, cookie=self.cookie(a.reset_password(word("token"), word("password"))))
            elif action == "verify":
                self.send_json({"address": a.verify_email(word("token"))}, True)
            elif action == "signin/ask":
                a.signin_ask(word("email"), self.address())
                self.send_json({"ok": True}, True)
            elif action == "signin":
                self.send_json({"ok": True}, True, cookie=self.cookie(a.signin(word("token"))))
            elif action.startswith("admin/"):
                if user is None or user["role"] != "admin":
                    self.send_json({"error": "only admins"}, True, 403 if user else 401)
                elif action == "admin/prune":                       # delete older entries now, once
                    days = data.get("days")
                    if not isinstance(days, int) or isinstance(days, bool) or not 1 <= days <= 3650:
                        raise AccountError("days from 1 to 3650")
                    what = word("what")
                    if what == "jobs":
                        n = logs.purge(self.root, days)
                    elif what in ("user", "admin"):
                        n = a.prune(what, days)
                    else:
                        raise AccountError("no such log")
                    a.note(user["name"], "prune log", f"{what} older than {days} days: {n}")
                    self.send_json({"deleted": n}, True)
                elif action in ("admin/usage_settings", "admin/usage_limits"):
                    u, what = self.usage, action.removeprefix("admin/")
                    if what == "usage_settings":
                        detail = ", ".join(f"{k} {v}" for k, v in u.set_settings(data).items())
                    else:
                        u.set_limits(word("name"), data)
                        detail = f"{word('name')}: {data.get('quota_process_units')} units, {data.get('quota_download_gb')} GB"
                    a.note(user["name"], what.replace("_", " "), detail)
                    self.send_json({"ok": True}, True)
                elif action == "admin/default_setup":               # the setup of who may not choose one (permission choose_setup)
                    name = word("name")
                    self.runs.setup.profile_text(name)                 # an existing profile, else AccountError
                    a.set_default_setup(name)
                    a.note(user["name"], "default setup", name)
                    self.send_json({"default_setup": name}, True)
                elif action == "admin/banner":                      # the message at the top of every page; empty: none
                    text = a.set_banner(data.get("text") if isinstance(data.get("text"), str) else "")
                    a.note(user["name"], "banner", text or "removed")
                    self.send_json({"banner": text}, True)
                elif action == "admin/run":
                    reason = self.jobs.start(word("job"))
                    if reason:
                        raise AccountError(reason)
                    a.note(user["name"], "run", word("job"))
                    self.send_json({"ok": True}, True)
                else:
                    self.send_json(a.manage(user, action.removeprefix("admin/"), data), True)
            elif action not in ("password", "orders", "orders/delete", "orders/place", "orders/key", "requests", "requests/withdraw", "requests/delete", "seen", "decide", "inbox/read", "inbox/delete", "profile", "settings", "delete_me", "sets/add", "sets/change", "sets/items", "sets/share", "sets/delete", "requests/start", "requests/cancel", "requests/edit", "process", "places/add", "places/change", "places/delete", "ratings/set", "favourites/set", "hidden/set", "featured/set", "featured/order", "setup/check", "setup/save", "setup/change", "setup/delete", "requests/priority", "requests/hide", "queue"):
                self.send_json({"error": "no such action"}, True, 404)
            elif user is None:
                self.send_json({"error": "sign in first"}, True, 401)
            elif action == "password":
                self.send_json({"ok": True}, True, cookie=self.cookie(a.change_password(user, word("old"), word("new"))))
            elif action == "orders":
                self.send_json({"id": a.save_order(user, data.get("name"), data.get("items"), data.get("kinds"))}, True)
            elif action == "orders/place":
                a.place_order(user, data.get("items"), data.get("kinds"))
                self.send_json({"ok": True, "limits": a.order_limits(user), "key": a.download_key(user, data["items"])}, True)
            elif action == "orders/key":                               # the script of one capture
                if not isinstance(data.get("items"), list) or len(data["items"]) != 1 or not isinstance(data["items"][0], str):
                    raise AccountError("one capture")
                self.send_json({"key": a.download_key(user, data["items"])}, True)
            elif action == "requests":
                wanted = self.with_setup(user, data.get("data")) if data.get("kind") == "processing" else data.get("data")
                self.send_json({"id": a.add_request(user, data.get("kind"), wanted, known_captures(self.reports))}, True)
            elif action == "setup/check":                             # a profile checked; with captures: those processed with it already
                out = self.runs.setup.check(data.get("text"))
                names = data.get("captures")
                if out.get("ok") and isinstance(names, list) and names:
                    if len(names) > 500 or not all(isinstance(c, str) and CAPTURE.fullmatch(c) for c in names):
                        raise AccountError("1 to 500 captures")
                    todo = self.runs.setup.todo(data["text"], [c.split()[0] for c in names])
                    out["processed"] = [c for c in names if not todo.get(c.split()[0])]
                self.send_json(out, True)
            elif action == "queue":                                   # hypso-prod's queue: pause, stop, resume, clear a job
                if "queue" not in user["permissions"]:
                    raise AccountError("managing the queue needs the permission queue")
                if word("action") == "runs_clear":                    # dataset runs out of the list (Processing queue page)
                    a.clear_runs(user, data)
                    self.send_json({"ok": True}, True)
                    return
                if word("action") == "forget":                        # done or taken-out jobs out of their list
                    n = self.runs.queue_forget(word("list"), data.get("jobs"), data.get("older_days"))
                    a.note(user["name"], "queue forget", f"{word('list')}: {n}{' older than ' + str(data['older_days']) + ' days' if data.get('older_days') else ''}")
                    self.send_json({"ok": True, "removed": n}, True)
                    return
                if word("action") == "move":                          # a waiting job up, down, next or last (renamed here)
                    order = self.runs.queue_move(word("job"), word("where"))
                    a.note(user["name"], "queue move", f"{word('job')} {word('where')}")
                    self.send_json({"ok": True, "order": order}, True)
                    return
                self.runs.queue_control(word("action"), data.get("job"))
                a.note(user["name"], "queue " + word("action"), str(data.get("job") or ""))
                told = {"pause": "was paused by {}: the job running now finishes, and the waiting jobs start when the queue is resumed.",
                        "pause-after": "is pausing after the current capture, by {}: the capture being processed finishes, then the job waits in the queue with its other captures until the queue is resumed.",
                        "stop": "was stopped by {}: it carries on from where it stopped when the queue is resumed (finished captures are kept).",
                        "resume": "was resumed by {}: the jobs in it run again in their order."}.get(word("action"))
                if told:                                          # the people whose processing waits or runs in it
                    a.tell_requests(self.runs.in_queue(), "The processing queue " + told.format(user["name"]))
                self.send_json({"ok": True}, True)
            elif action in ("setup/save", "setup/change", "setup/delete"):   # processing setups (profiles): permission setups
                if "setups" not in user["permissions"]:
                    raise AccountError("adding, changing and deleting processing setups needs the permission setups")
                st, name = self.runs.setup, data.get("name")
                if action == "setup/save":
                    st.save(name, data.get("text"), data.get("about", ""), user["name"])
                elif action == "setup/change":
                    st.change(name, data.get("text"), data.get("about", ""), user["name"])
                else:
                    st.delete(name, user["name"])
                a.note(user["name"], action.replace("setup/", "") + " profile", str(name))
                self.send_json({"ok": True}, True)
            elif action == "requests/priority":                       # who starts it (approvers, admins): also while it waits in the queue
                request = a.request(data.get("id"))
                decides = user["role"] == "admin" or ("processing" in user["approves"] and request["user"] != user["name"])
                if request["kind"] != "processing" or not (a.may_start(user, request) or decides) or request["status"] not in ("new", "accepted", "failed", "partial", "queued"):
                    raise AccountError("you may not do this")
                priority = check_priority(user, data.get("priority"))
                a.set_priority(request["id"], priority, user["name"])
                self.runs.set_priority(request["id"], priority)
                self.send_json({"ok": True}, True)
            elif action == "seen":
                a.seen(user)
                self.send_json({"ok": True}, True)
            elif action == "sets/add":
                self.send_json({"id": a.add_set(user, data)}, True)
            elif action == "sets/delete":
                a.delete_set(user, data.get("id"))
                self.send_json({"ok": True}, True)
            elif action in ("sets/change", "sets/items", "sets/share"):
                {"sets/change": a.change_set, "sets/items": a.set_items, "sets/share": a.share_set}[action](user, data)
                self.send_json({"ok": True}, True)
            elif action == "profile":
                a.set_profile(user, data)
                self.send_json({"ok": True}, True)
            elif action == "settings":
                self.send_json({"ok": True, **a.set_settings(user, data)}, True)
            elif action == "delete_me":
                a.delete_me(user, word("password"))
                self.send_json({"ok": True}, True, cookie=self.cookie(None))
            elif action in ("inbox/read", "inbox/delete"):
                (a.read_messages if action == "inbox/read" else a.delete_messages)(user, data["id"] if isinstance(data.get("id"), int) else None)
                self.send_json({"ok": True}, True)
            elif action == "decide":
                a.decide(user, data.get("id"), data.get("approve"), data.get("note", ""))
                told = None
                if data.get("approve") and data.get("start") in ("now", "queue"):      # the approval stands also when the start fails
                    try:
                        self.start_request(user, data["id"], data["start"])
                    except AccountError as error:
                        told = f"Approved, but not started: {error}"
                self.send_json({"ok": True, "told": told}, True)
            elif action == "ratings/set":
                self.ratings.rate(user, data.get("capture"), data.get("stars"), data.get("note", ""), self.capture_names() - self.gone_for(user))
                self.send_json(self.ratings.of(data["capture"], user), True)
            elif action == "hidden/set":
                everyone = data.get("everyone", False)
                self.hides.set(user, data.get("capture"), data.get("hide"), everyone, data.get("reason", ""), self.capture_names() - self.gone_for(user))
                if everyone is True:
                    a.note(user["name"], "hide for everyone" if data.get("hide") is True else "show again for everyone", f"{data.get('capture')}: {data.get('reason', '')}".rstrip(": "))
                self.send_json(self.hides.lists(user, self.gone_for(user)), True)
            elif action in ("featured/set", "featured/order"):
                if action == "featured/set":
                    self.featured.set(user, data.get("capture"), data.get("on"), data.get("note", ""), self.capture_names() - self.gone_for(user))
                    a.note(user["name"], "feature" if data.get("on") is True else "unfeature", str(data.get("capture")))
                else:
                    self.featured.order(user, data.get("captures"))
                self.send_json({"featured": self.featured.list(user, self.gone_for(user)), "may": True}, True)
            elif action == "favourites/set":
                known = self.capture_names() - self.gone_for(user)
                names = [c for c in data.get("captures", []) if c in known] if isinstance(data.get("captures"), list) else data.get("captures")
                self.send_json({"ok": True, "id": self.accounts.favourites(user, names, data.get("on") is True)}, True)
            elif action == "places/add":                              # one place, or several (an import: {"places": [...]})
                many = data.get("places")
                ids = self.places.add_many(user, many, self.seen_here(user)) if many is not None else self.places.add(user, data, self.seen_here(user))
                self.send_json({"id": ids}, True)
            elif action == "places/change":
                self.places.change(user, data, self.seen_here(user))
                self.send_json({"ok": True}, True)
            elif action == "places/delete":
                self.places.delete(user, data.get("id"))
                self.send_json({"ok": True}, True)
            elif action == "process":
                self.send_json(self.process_directly(user, data), True)
            elif action == "requests/start":
                self.start_request(user, data.get("id"), word("mode"), data.get("over") is True)
                self.send_json({"ok": True}, True)
            elif action == "requests/cancel":                       # out of the queue while it waits: who starts it, or its own person
                request = a.request(data.get("id"))
                if not (a.may_start(user, request) or request["user"] == user["name"] or "queue" in user["permissions"]):
                    raise AccountError("you may not do this")
                self.runs.cancel(data["id"], user["name"])
                a.note(user["name"], "cancel", str(data["id"]))
                self.runs.follow()
                self.send_json({"ok": True}, True)
            elif action == "requests/edit":
                a.edit_request(user, data.get("id"), self.with_setup(user, data.get("data"), a.request(data.get("id"))), known_captures(self.reports))
                self.send_json({"ok": True}, True)
            elif action == "requests/withdraw":
                a.withdraw_request(user, data.get("id") if isinstance(data.get("id"), int) else -1)
                self.send_json({"ok": True}, True)
            elif action == "requests/hide":                        # finished ones out of a list (own, or staff: Processing requests)
                self.send_json({"changed": a.hide_requests(user, data.get("ids"), data.get("hide", True) is not False, bool(data.get("staff")))}, True)
            elif action == "requests/delete":
                a.delete_request(user, data.get("id"))
                self.send_json({"ok": True}, True)
            else:
                a.delete_order(user, data.get("id") if isinstance(data.get("id"), int) else -1)
                self.send_json({"ok": True}, True)
            self.record(action, user, data)
        except AccountError as error:
            if action == "login":
                self.record("failed sign-in", next(({"name": u["name"]} for u in a.users() if u["name"].lower() == word("name").strip().lower()), {"name": "(unknown name)"}), {})
            self.send_json({"error": str(error), **({"over": True} if isinstance(error, OverAllocation) else {})}, True, 400)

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

    def send_download(self, filename: str, text: str, body: bool) -> None:
        data = text.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if body:
            self.wfile.write(data)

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
                          "request_status": r["status"], "run_state": self.runs.state(r["id"])})   # kept in step: run_state (2026-12-11)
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
        if "choose_setup" not in user["permissions"]:                  # the default setup; kept when someone else's request is changed
            kept = (before or {}).get("data", {})
            out.pop("setup", None)
            if kept.get("setup") is not None:
                out["setup"] = kept["setup"]
            else:
                out["profile"] = kept.get("profile") or self.accounts.default_setup()
            if out.get("profile") == "standard" and not setup.available():   # nothing to check it with here: no profile is standard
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
        captures = out.get("captures")
        if setup.available() and isinstance(captures, list) and captures and all(isinstance(c, str) and CAPTURE.fullmatch(c) for c in captures):
            _, text = setup.profile_of({**out, "methods": out.get("methods") or []})
            todo = setup.todo(text, [c.split()[0] for c in captures])
            done = [c.split()[0] for c in captures if not todo.get(c.split()[0])]
            if done:
                raise AccountError(f"{len(done)} of the captures have all the results of this setup already ({', '.join(done[:3])}"
                                   f"{' ...' if len(done) > 3 else ''}): leave them out. Results are never made again with the same settings")
        return out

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

    def gone_for(self, user) -> set:
        """The captures this person (or a visitor) may not see: none (a hidden dataset hides only itself, not its captures)."""
        return set()

    def seen_here(self, user: dict) -> dict:
        """{capture: footprint} of what this person sees in the catalog now."""
        return dict(footprints(self.catalog))

    def gzip_ok(self) -> bool:
        return "gzip" in self.headers.get("Accept-Encoding", "").lower()

    def send_cached(self, path: Path, parts: list, body: bool) -> None:
        """A file that is not a metered download: with an ETag (an unchanged file costs a 304), and gzip-compressed for text
        (JSON, scripts, styles, pages) when the browser takes it; the compressed copy is kept until the file changes."""
        st = path.stat()
        zipped = path.suffix in COMPRESS and st.st_size >= 1024 and self.gzip_ok()
        tag = f'"{st.st_mtime_ns:x}-{st.st_size:x}{"-gz" if zipped else ""}"'
        cache = cache_for(path, parts)
        if tag in [x.strip() for x in self.headers.get("If-None-Match", "").split(",")]:
            self.send_response(304)
            self.send_header("ETag", tag)
            self.send_header("Cache-Control", cache)
            self.send_header("Vary", "Accept-Encoding")
            self.end_headers()
            return
        data = gzipped(path, st) if zipped else None
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(path.name)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(len(data) if data is not None else st.st_size))
        if data is not None:
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Vary", "Accept-Encoding")
        self.send_header("ETag", tag)
        self.send_header("Cache-Control", cache)
        self.end_headers()
        if not body:
            return
        if data is not None:
            self.wfile.write(data)
            return
        with open(path, "rb") as f:
            while block := f.read(1 << 20):
                self.wfile.write(block)

    def send_json(self, value, body: bool, status: int = 200, cookie: str | None = None):
        data = json.dumps(value).encode()
        self.send_response(status)
        if cookie:
            self.send_header("Set-Cookie", cookie)
        self.send_header("Content-Type", "application/json")
        if len(data) >= 2048 and self.gzip_ok():                   # the larger answers (decide, logs, available reports)
            data = gzip.compress(data, 5)
            self.send_header("Content-Encoding", "gzip")
        self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if body:
            self.wfile.write(data)

    def address(self) -> str:
        """The visitor's address, for the limits on sign-in and account requests. Behind the proxy (--behind-https) the
        connection comes from the proxy: then the last entry of X-Forwarded-For, the one the proxy added (earlier entries
        come from the visitor and prove nothing). Empty when unknown: then only the per-name limit applies."""
        if not (self.secure or self.proxy_files):
            return self.client_address[0]
        return self.headers.get("X-Forwarded-For", "").split(",")[-1].strip()[:64]

    def end_headers(self):
        for key, value in security.HEADERS:                          # on every answer, errors too
            self.send_header(key, value)
        super().end_headers()

    def log_message(self, *args):
        pass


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
                email_signin=(), proxy_files: bool = False) -> ThreadingHTTPServer:
    catalog, reports = Path(catalog).expanduser(), Path(reports or config.reports()).expanduser()
    accounts = Path(accounts or config.accounts()).expanduser()
    root = reports.parent
    tree = tree or config.tree()
    jobs, people = Jobs(tree, catalog, reports, root / "logs/portal"), Accounts(accounts)
    usage, places, ratings, hides, featured, popular = Usage(people), OwnPlaces(people), Ratings(people), Hides(people), Featured(people), Popular(people)
    jobs.setting = people.option                                       # how often and how fast the capture servers are asked
    people.signin_domains = tuple(d.strip().lower().lstrip("@") for d in email_signin if d.strip())
    handler = type("CatalogHandler", (Handler,), {"catalog": catalog, "reports": reports, "jobs": jobs, "root": root, "runs": Runs(tree, root, people, usage),
                   "accounts": people, "usage": usage, "places": places, "ratings": ratings, "hides": hides, "featured": featured, "popular": popular, "require_login": require_login, "secure": secure, "visitors": visitors,
                   "proxy_files": proxy_files, "inner": inner_folders(catalog, reports)})
    server = ThreadingHTTPServer((host, port), handler)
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
    print(f"http://{args.host}:{args.port}  (catalog {args.catalog.expanduser()}; Ctrl+C stops)")
    if args.reload:
        threading.Thread(target=restart_on_change, daemon=True).start()
    pid_path.parent.mkdir(parents=True, exist_ok=True)
    pid_path.write_text(f"{os.getpid()}\n")
    # --stop sends SIGTERM: finish the requests being answered, then end (shutdown must come from another thread)
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=server.shutdown, daemon=True).start())
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        if running(pid_path) == os.getpid():
            pid_path.unlink(missing_ok=True)
    print("stopped")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
