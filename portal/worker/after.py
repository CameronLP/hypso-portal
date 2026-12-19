"""After a capture: once hypso-workflow has finished a capture (its state.json step "finished", the last step of a
capture's processing, after the AC methods, images and record), the capture is put in the catalog and its analysis made
at once, not when the whole batch (a request or a dataset's queue job) has ended or at the next rescan.

The worker looks every half minute (``scan``): only the state.json files whose time changed are read. For the captures
finished since the last look it runs, one after another in a thread of their own, the catalog index and the website's
facts, RGBs, pictures of products (chlorophyll-a, Rrs), provenance, place names and the matchups with in-situ measurements (all of them only do new or changed
captures), then the captures' analysis pages (``portal.reports --capture``), like the rescan pages: only when no pages are
being made and there is the memory (PAGE_MEMORY_GB), else at the next look. ``<root>/portal/after.json`` keeps which
finish was handled, the pages still to make, the captures an admin asked to make again (``regenerate``: pictures
with ``--force`` at once, pages with ``--force`` like the others) and those whose in-situ matchups were asked for again
(``insitu``: ``portal.build.validation --fresh``), so a restarted worker goes on; a first start takes the captures finished
so far as handled (the rescans are there for the library as it is).
"""
from __future__ import annotations

import json
import os
import subprocess
import threading
import time
from pathlib import Path

from portal.common import config
from portal.common.paths import capture_files

BUILDS = ("index", "facts", "swaths", "renders", "provenance", "places", "positions", "validation")    # in this order: the catalog first
STATE_FILE = "state.json"


def finished_at(folder: Path) -> str:
    """When the capture's processing last finished (hypso-workflow's step "finished"), "" when it has not."""
    try:
        step = json.loads((folder / STATE_FILE).read_text()).get("finished") or {}
    except (OSError, ValueError, AttributeError):
        return ""
    return (step.get("time_utc") or "?") if step.get("status") == "done" else ""


class AfterCapture:
    def __init__(self, root: Path, jobs, reports: Path, catalog: Path, enough_memory, pages_running):
        self.root, self.jobs, self.reports, self.catalog = Path(root), jobs, Path(reports), Path(catalog)
        self.enough_memory, self.pages_running = enough_memory, pages_running
        self.library = self.root / "library" / "captures"
        self.file = self.root / "portal" / "after.json"
        self.mtimes: dict[str, int] = {}
        self.busy = threading.Lock()                             # one round of builds and pages at a time
        try:
            saved = json.loads(self.file.read_text())
            self.seen, self.pages, self.started = dict(saved["seen"]), list(saved["pages"]), True
            self.redo, self.redo_pages = list(saved.get("redo", [])), list(saved.get("redo_pages", []))
            self.again = list(saved.get("insitu", []))
        except (OSError, ValueError, KeyError, TypeError):
            self.seen, self.pages, self.started = {}, [], False
            self.redo, self.redo_pages, self.again = [], [], []

    def _save(self) -> None:
        self.file.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.file.with_name(f"{self.file.name}.tmp")
        tmp.write_text(json.dumps({"seen": self.seen, "pages": self.pages, "redo": self.redo, "redo_pages": self.redo_pages,
                                   "insitu": self.again},
                                  indent=0, sort_keys=True))
        os.replace(tmp, self.file)

    def scan(self) -> list[str]:
        """The captures finished since the last look (none at the very first look: those are taken as handled)."""
        new = []
        try:
            folders = [p.parent for p in capture_files(self.library, "", STATE_FILE)]   # YYYY/YYYY_MM/<capture>, or flat before the move
        except OSError:
            return []
        for folder in folders:
            try:
                mtime = (folder / STATE_FILE).stat().st_mtime_ns
            except OSError:
                continue
            if self.mtimes.get(folder.name) == mtime:
                continue
            self.mtimes[folder.name] = mtime
            at = finished_at(folder)
            if at and self.seen.get(folder.name) != at:
                self.seen[folder.name] = at
                new.append(folder.name)
        if not self.started:                                       # the first look: the library as it is, nothing to do
            self.started, new = True, []
            self._save()
        elif new:
            self._save()
        return sorted(new)

    def regenerate(self, names: list[str]) -> None:
        """An admin asked (Administration or a capture's page): these captures' pictures of products and analysis pages
        made again, also when up to date; done at the next look."""
        self.redo = sorted(set(self.redo) | set(names))
        self._save()
        print(f"{time.strftime('%F %T')} after capture: {len(names)} to make again", flush=True)

    def insitu(self, names: list[str]) -> None:
        """Someone asked (a capture's In-situ matchups): these captures matched again with in-situ data asked for again
        (``portal.build.validation --fresh``); done at the next look."""
        self.again = sorted(set(self.again) | set(names))
        self._save()
        print(f"{time.strftime('%F %T')} after capture: {len(names)} to match with in-situ data again", flush=True)

    def tick(self) -> None:
        """A look, and the work that is due (in a thread: the worker's other parts go on meanwhile)."""
        if self.busy.locked():
            return
        new = self.scan()
        if not new and not self.pages and not self.redo and not self.redo_pages and not self.again:
            return
        threading.Thread(target=self._work, args=(new,), daemon=True, name="after capture").start()

    def _run(self, name: str, cmd: list[str], timeout: int) -> int:
        with open(self.root / "logs" / "portal" / "after_capture.log", "a") as log:
            log.write(f"{time.strftime('%F %T')} {name}: {' '.join(cmd)}\n")
            log.flush()
            try:
                return subprocess.run(cmd, cwd=config.CODE, stdout=log, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                                      timeout=timeout, env={**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}).returncode
            except (OSError, subprocess.SubprocessError) as error:
                log.write(f"{error}\n")
                return -1

    def _work(self, new: list[str]) -> None:
        with self.busy:
            (self.root / "logs" / "portal").mkdir(parents=True, exist_ok=True)
            if new:
                commands = self.jobs.commands()
                for name in BUILDS:
                    if self.jobs.jobs.get(name, {}).get("state") == "running":     # an admin's rescan of it runs already
                        continue
                    rc = self._run(name, commands[name], 1800)
                    if rc and name == "index":                                     # without the catalog the others see nothing
                        print(f"{time.strftime('%F %T')} after capture: index failed (rc={rc}), {', '.join(new)} at the next one", flush=True)
                        for c in new:
                            self.seen.pop(c, None)
                            self.mtimes.pop(c, None)
                        self._save()
                        return
                self.pages = sorted(set(self.pages) | set(new))
                self._save()
                print(f"{time.strftime('%F %T')} after capture: {', '.join(new)} in the catalog", flush=True)
            if self.again:                                                         # in-situ matchups: light (seconds a capture)
                todo, self.again = self.again, []
                rc = self._run("validation", [*self.jobs.commands()["validation"], "--capture", *todo, "--fresh"], 1800)
                self._save()
                print(f"{time.strftime('%F %T')} after capture: in-situ matchups of {len(todo)} looked for again: rc={rc}", flush=True)
            if self.redo:                                                          # pictures at once: light
                todo, self.redo = self.redo, []
                rc = self._run("renders", [*self.jobs.commands()["renders"], "--capture", *todo, "--force"], 3600)
                self.redo_pages = sorted(set(self.redo_pages) | set(todo))
                self._save()
                print(f"{time.strftime('%F %T')} after capture: pictures of {len(todo)} made again: rc={rc}", flush=True)
            if self.redo_pages and not self.pages_running() and self.enough_memory():
                todo, self.redo_pages = self.redo_pages, []
                self.pages = [c for c in self.pages if c not in todo]
                self._save()
                rc = self._run("pages", [self.jobs.python, "-m", "portal.reports", "--catalog", str(self.catalog),
                                         "--reports", str(self.reports), "--capture", *todo, "--force"], 6 * 3600)
                print(f"{time.strftime('%F %T')} after capture: pages of {len(todo)} made again: rc={rc}", flush=True)
            if self.pages and not self.pages_running() and self.enough_memory():
                todo, self.pages = self.pages, []
                self._save()
                rc = self._run("pages", [self.jobs.python, "-m", "portal.reports", "--catalog", str(self.catalog),
                                         "--reports", str(self.reports), "--capture", *todo], 6 * 3600)
                print(f"{time.strftime('%F %T')} after capture: pages of {', '.join(todo)}: rc={rc}", flush=True)
