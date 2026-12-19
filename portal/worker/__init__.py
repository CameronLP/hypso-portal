"""The portal's worker: everything the website starts or does in the background, in a process of its own.

``python -m portal.worker`` (detached: ``nohup setsid python -m portal.worker > worker.log 2>&1 < /dev/null &``;
``--status``, ``--stop``). It takes the server's jobs from ``<root>/portal/outbox`` (rescans, requests to start), runs the
rescans that are due (fetches every so many hours), follows the requests that run, puts each capture whose processing
finished in the catalog and makes its analysis at once (portal.worker.after), tells people about new captures at their
watched pins and regions, keeps the satellites' orbit elements fresh (tle.json), and cleans up old sessions and logs. It writes a heartbeat every few seconds; without one the
website starts nothing. One worker per data folder (a lock). Paths as the server: ``HYPSO_ROOT``, ``HYPSO_PROD``.
"""
from __future__ import annotations

import argparse
import fcntl
import json
import os
import signal
import sqlite3
import subprocess
import sys
import threading
import time
from pathlib import Path

from portal.common import config, mail, outbox
from portal.common.catalog import catalog_datasets, footprints, hidden_captures
from portal.web import logs
from portal.web.accounts import Accounts
from portal.web.admin import PAGE_MEMORY_GB, Jobs, free_gb, reports_running
from portal.web.own_places import OwnPlaces
from portal.web.runs import Runs
from portal.web.usage import Usage
from portal.worker.after import AfterCapture

EVERY = {"beat": 5, "outbox": 2, "mail": 5, "follow": 20, "pages": 60, "due": 300, "places": 300, "after": 30, "clean": 3600, "checks": 300, "tle": 6 * 3600}   # seconds


class Worker:
    def __init__(self, catalog: Path, reports: Path, accounts: Path, tree: Path | None = None):
        self.catalog, self.reports = Path(catalog).expanduser(), Path(reports).expanduser()
        self.root, self.tree = self.reports.parent, Path(tree or config.tree())
        self.people = Accounts(Path(accounts).expanduser())
        self.usage, self.places = Usage(self.people), OwnPlaces(self.people)
        self.jobs = Jobs(self.tree, self.catalog, self.reports, self.root / "logs/portal", root=self.root)
        self.jobs.setting = self.people.option                  # how often and how fast the capture servers are asked
        self.runs = Runs(self.tree, self.root, self.people, self.usage)
        self.after = AfterCapture(self.root, self.jobs, self.reports, self.catalog,          # a capture finished: catalog, analysis
                                  enough_memory=lambda: free_gb() >= PAGE_MEMORY_GB, pages_running=reports_running)
        self.last: dict[str, float] = {}
        self.footprints_seen = None
        for name, job in self.jobs.states().items():           # from a worker before this one: what it left running did not finish
            if job.get("state") == "running":
                job.update(state="failed", ended=time.time(), now="the worker was stopped")
            if job.get("state") != "waiting":
                self.jobs.jobs[name] = job
        self.jobs._save()

    def rescan(self, name: str) -> None:
        job = self.jobs.claim(name)                               # here, in order; the work in a thread of its own
        if job is None:
            print(f"{time.strftime('%F %T')} rescan {name}: unknown or running already, not started again", flush=True)
            return
        threading.Thread(target=self.jobs.finish, args=(name, job), daemon=True, name=f"rescan {name}").start()

    def take_outbox(self) -> int:
        """Do the jobs the server left, oldest first; each one is deleted when taken, done or not."""
        done = 0
        for path, job in outbox.waiting(self.root):
            path.unlink(missing_ok=True)
            try:
                if job.get("kind") == "rescan":
                    self.rescan(str(job.get("name")))
                elif job.get("kind") == "request" and job.get("mode") in ("now", "queue"):
                    self.runs.launch(int(job["id"]), job["mode"])
                elif job.get("kind") == "regenerate" and isinstance(job.get("captures"), list):
                    self.after.regenerate([str(c) for c in job["captures"]])
                elif job.get("kind") == "insitu" and isinstance(job.get("captures"), list):
                    self.after.insitu([str(c) for c in job["captures"]])
                elif job.get("kind") == "queue":
                    self.runs.queue_launch(str(job.get("action")), job.get("job"), bool(job.get("resume")))
                else:
                    print(f"unknown job {path.name}: {job}", flush=True)
            except (KeyError, ValueError, TypeError) as error:
                print(f"bad job {path.name}: {error}", flush=True)
            done += 1
        return done

    def watch_places(self) -> None:
        """When the catalog's footprints change: tell the people of watched places about new captures there."""
        stamp = (self.catalog / "footprints.json").stat().st_mtime_ns
        if stamp == self.footprints_seen:
            return
        hidden = lambda user: hidden_captures(self.catalog, self.people.hidden_datasets(user, catalog_datasets(self.catalog)))  # noqa: E731
        self.places.watch(footprints(self.catalog), hidden)
        self.footprints_seen = stamp

    def send_mail(self) -> int:
        """The mails waiting: sent when a mail server is set (portal.common.mail), else saved as files in <root>/portal/mail
        (only the owner can read them). A failed one is tried again later, at most MAIL_TRIES times."""
        from portal.web.accounts import MAIL_TRIES
        try:
            s = mail.settings()
        except mail.MailError as error:
            print(f"{time.strftime('%F %T')} mail settings: {error}", flush=True)
            return 0
        really, done = mail.configured(s), 0
        for m in self.people.mails_waiting():
            try:
                message = mail.message(m["address"], m["subject"], m["body"], s)
                if really:
                    mail.send(message, s)
                    self.people.mail_done(m["id"], "sent")
                else:
                    mail.save(message, self.root / "portal" / "mail", f"{m['id']:06d}_{m['kind']}")
                    self.people.mail_done(m["id"], "saved")
                done += 1
            except (mail.MailError, ValueError, OSError) as error:
                last = m["tries"] + 1 >= MAIL_TRIES
                self.people.mail_done(m["id"], "failed" if last else "waiting", str(error))
                print(f"{time.strftime('%F %T')} mail {m['id']} to {m['address']}: {error}{' (given up)' if last else ''}", flush=True)
        return done

    def request_pages(self) -> None:
        """The analysis pages of the captures of an ended request that asked for them (pages), one request at a time, when no
        pages are being made and the memory is there (as the rescan pages); told to its person when made."""
        if reports_running() or free_gb() < PAGE_MEMORY_GB:
            return
        due = self.runs.pages_due()
        if not due:
            return
        r, captures = due[0]
        folder = self.runs.folder(r["id"])
        (folder / "pages").write_text(f"started {time.strftime('%F %T')}\n")
        cmd = [self.jobs.python, "-m", "portal.reports", "--catalog", str(self.catalog), "--reports", str(self.reports), "--capture", *captures]

        def run() -> None:
            with open(folder / "pages.log", "w") as log:
                try:
                    rc = subprocess.run(cmd, cwd=config.CODE, stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, timeout=6 * 3600,
                                        env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}).returncode
                except (OSError, subprocess.TimeoutExpired) as error:
                    log.write(f"{error}\n")
                    rc = -1
            (folder / "pages").write_text(f"{'done' if rc == 0 else f'failed (rc={rc})'} {time.strftime('%F %T')}\n")
            self.people.tell_owner(r["id"], f"The analysis pages of your request {r['id']} ({len(captures)} capture{'s' if len(captures) > 1 else ''}) "
                                   + ("are made: open a capture and its analysis pages." if rc == 0 else "could not all be made: the admins can see why in its folder (pages.log)."))
            print(f"{time.strftime('%F %T')} pages of request {r['id']}: rc={rc}", flush=True)
        threading.Thread(target=run, daemon=True, name=f"pages {r['id']}").start()

    def checksum_news(self) -> bool:
        """The last checksum run (nightly or by hand), once it is done: files that differ from their record, are missing or
        cannot be read are told to the admins, once per run (<root>/portal/checksums_told holds the run told last)."""
        try:
            run = json.loads((self.reports / "library_checksums.json").read_text()).get("run") or {}
        except (OSError, ValueError):
            return False
        told = self.root / "portal" / "checksums_told"
        try:
            last = told.read_text().strip()
        except OSError:
            last = ""
        if not run.get("done") or run.get("started", "") == last:
            return False
        bad = {k: run.get(k) or [] for k in ("differs", "missing", "unreadable")}
        if any(bad.values()):
            parts = [f"{len(v)} {k if k != 'differs' else 'differ from their record'}" for k, v in bad.items() if v]
            first = next(v[0] for v in bad.values() if v)
            self.people.tell_admins(f"Library checksums ({run.get('started', '')}): {', '.join(parts)} of {run.get('checked', 0)} products read, e.g. {first}. "
                                    "See Administration, Status, Library.", "#/admin/system", "library")
        told.write_text(run.get("started", "") + "\n")
        return any(bad.values())

    def orbits(self) -> None:
        """The satellites' orbit elements (reports/tle.json, from CelesTrak; the file itself is kept when younger than two
        hours or when CelesTrak cannot be reached), in a thread: the network must not hold up the heartbeat."""
        from portal.build import tle

        def run() -> None:
            try:
                tle.main(["--reports", str(self.reports)])
            except Exception as error:  # noqa: BLE001  (a thread of its own: reported, not raised)
                print(f"{time.strftime('%F %T')} tle: {type(error).__name__}: {error}", flush=True)
        threading.Thread(target=run, daemon=True, name="tle").start()

    def clean(self) -> None:
        self.people.purge()
        self.people.expiry_notices()                                   # accounts that expire within two weeks: told once
        logs.purge(self.root, self.people.option("log_job_days"))

    def tick(self, now: float | None = None) -> None:
        """One round: what is due of the work above. One part that fails does not stop the others."""
        now = time.time() if now is None else now
        parts = {"beat": lambda: outbox.beat(self.root, running=[n for n, j in self.jobs.jobs.items() if j.get("state") == "running"]),
                 "outbox": self.take_outbox, "mail": self.send_mail, "follow": self.runs.follow, "pages": self.request_pages, "due": lambda: [self.rescan(n) for n in self.jobs.due(now)],
                 "places": self.watch_places, "after": self.after.tick, "clean": self.clean, "checks": self.checksum_news, "tle": self.orbits}
        for name, do in parts.items():
            if now - self.last.get(name, 0) < EVERY[name]:
                continue
            self.last[name] = now
            try:
                do()
            except (OSError, sqlite3.Error, ValueError, KeyError, subprocess.SubprocessError) as error:
                print(f"{time.strftime('%F %T')} {name}: {type(error).__name__}: {error}", flush=True)

    def forever(self, stop: threading.Event) -> None:
        while not stop.is_set():
            self.tick()
            stop.wait(1)


def _ours(pid: int) -> bool:
    try:
        return b"portal.worker" in Path(f"/proc/{pid}/cmdline").read_bytes()
    except OSError:
        return False


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--accounts", type=Path, default=config.accounts())
    what = parser.add_mutually_exclusive_group()
    what.add_argument("--status", action="store_true", help="is a worker running for these folders?")
    what.add_argument("--stop", action="store_true", help="stop it and wait until it has ended")
    args = parser.parse_args(argv)
    root = args.reports.expanduser().parent
    beat = outbox.heartbeat(root) or {}
    pid = int(beat.get("pid", 0))
    if args.status:
        up = outbox.alive(root) and _ours(pid)
        print(f"running, pid {pid}, last beat {time.time() - beat['time']:.0f} s ago" if up else "not running")
        return 0 if up else 1
    if args.stop:
        if not (pid and _ours(pid)):
            print("not running")
            return 0
        os.kill(pid, signal.SIGTERM)
        for _ in range(150):
            if not _ours(pid):
                print(f"stopped the worker (pid {pid})")
                return 0
            time.sleep(0.2)
        print(f"pid {pid} has not ended", file=sys.stderr)
        return 1
    (root / "portal").mkdir(parents=True, exist_ok=True)
    lock = open(root / "portal" / "worker.lock", "a")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        print("a worker runs already for this data folder", file=sys.stderr)
        return 3
    stop = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    worker = Worker(args.catalog, args.reports, args.accounts)
    print(f"{time.strftime('%F %T')} worker for {root} (pid {os.getpid()}); Ctrl+C stops", flush=True)
    try:
        worker.forever(stop)
    except KeyboardInterrupt:
        pass
    (root / "portal" / "worker.json").unlink(missing_ok=True)       # the website knows at once
    print(f"{time.strftime('%F %T')} stopped", flush=True)
    return 0
