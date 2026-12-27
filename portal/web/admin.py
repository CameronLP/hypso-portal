"""What the admin page can start and show: a fixed list of jobs, one of each at a time, and the state of the system.

A job is a fixed command (nothing from the request gets into it), run by the Python of hypso-prod's ``.venv`` with its log in
``<root>/logs/portal``. Nothing here starts processing of captures.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
from portal.common import config, outbox
from portal.common.paths import capture_files
from pathlib import Path

PAGE_MEMORY_GB = 26                        # as refresh.sh: processing starts a capture only with 20 GB free
TITLES = {"index": "Rescan the library (new and changed captures)", "reindex": "Rebuild the whole catalog", "servers": "List the captures on the HYPSO servers",
          "sites": "Matchup sites and tags", "places": "Place names (new places only)", "facts": "Quick facts", "swaths": "RGBs as recorded", "renders": "Pictures of products", "provenance": "How captures were processed", "validation": "Matchups with in-situ measurements", "positions": "Captures away from their target",
          "pages": "Make analysis pages (at most 10)", "layout": "Check the library's folders (captures, reports and swaths under YYYY/YYYY_MM)",
          "layout_repair": "Repair the library's folders, then rebuild the catalog (only when nothing runs)", "places_1": "Places of the captures on the HYPSO-1 server", "places_2": "Places of the captures on the HYPSO-2 server",
          "library": "Measure the library (space, products against their records)", "checksums": "Verify checksums (reads every product of the library)",
          "checksums_night": "Verify checksums, a part (each night by itself)", "ancillary_night": "Rerun AC without the day's ancillary data (each night by itself)",
          "satellites_night": "PACE OCI and OLCI files for the matchups (each night by itself)"}
DESCRIPTIONS = {   # what each rescan does, under its title on Management, Rescan
    "all": "The everyday ones one after another: the library, the servers' list, sites, place names, quick facts, RGBs, pictures, how captures were processed, those away from their target, and the matchups with in-situ measurements.",
    "index": "Reads the library for captures processed or changed since the last scan and adds them to the catalog. Fast; refresh.sh does it while the queue runs.",
    "reindex": "Reads every capture of the library again and builds the catalog anew. Slow and heavy on the disk; the old catalog is shown until it is done. Only when the catalog is wrong.",
    "servers": "Asks the HYPSO servers which captures they have, for Capture processing (names and times only; quick).",
    "sites": "Matchup sites and their tags from hypso-calval's sites list, for filters and the map.",
    "places": "Names of new places (towns, seas) from OpenStreetMap's Nominatim, at most one a second; places already named are kept.",
    "facts": "Counts of water, land, cloud and usable pixels of each processed capture; only captures whose products changed are read.",
    "swaths": "The RGB pictures of each product as recorded and on the map; only new or changed products.",
    "renders": "Pictures of products (chlorophyll-a, Rrs and others) with fixed colour scales; only new or changed products.",
    "provenance": "How each capture was processed (calibration, package and method versions, masking), for the filters.",
    "validation": "Matches the library's captures at AERONET-OC and WATERHYPERNET sites with the in-situ measurements (hypso-calval), for the captures not matched yet or whose products changed, then the statistics of Validation (hypso-analysis). Which methods: datasets/portal_matchups/profile.yaml of hypso-prod. A capture takes seconds; after each processed capture by itself.",
    "positions": "Each capture's centre against where its target is (the position in its metadata, and the middle of the target's other captures): those over 300 km from both are listed under Status. Seconds; after each processed capture by itself.",
    "layout": "Checks that every capture, analysis page and swath picture is in the folder of its year and month (YYYY/YYYY_MM), from its name; only reading. Once a day by itself.",
    "layout_repair": "Moves what is in the wrong folder to where its name says, removes empty month folders, then rebuilds the whole catalog. Nothing is deleted. Refused unless the queue is empty and no pages are being made.",
    "pages": "Builds the analysis pages of up to 10 captures that have none. Needs much memory and slows processing down.",
    "places_1": "Asks the HYPSO-1 server for the place and time of each capture not known yet, for the map of captures not processed here. Can take hours.",
    "places_2": "Asks the HYPSO-2 server for the place and time of each capture not known yet, for the map of captures not processed here. Can take hours.",
    "checksums": "Reads every product of the library and compares its sha256 with the one recorded when it was made: finds files whose contents changed while their size and time did not (silent corruption). About 1 TB: hours, at the lowest priority, reading the shared disk. Only by hand for now.",
    "checksums_night": "As Verify checksums, but at most the GB set below, the products verified longest ago (or never) first, so the whole library is read again every few weeks. The worker starts it each night from the hour set below, not while the queue is processing; a product that differs, is missing or cannot be read is told to the admins.",
    "ancillary_night": "ACOLITE and Toybox products made without the day's weather and ozone data (ACOLITE's defaults, Toybox's fixed values or climatology), made again once the data is out: GEOS-IT a day after the capture, MERRA-2 about four weeks after. A capture is rerun only when the GMAO file of its hour downloads now, as a library reprocess of that method alone (one method a night, at most the captures set below, after every other job; not while another reprocess runs). Products made in mode onboard on purpose are left alone. Off at 0. What it found: ancillary_rerun.json in the reports.",
    "satellites_night": "For captures with an in-situ matchup only: PACE OCI and Sentinel-3 OLCI level 2 files around the site and time of the matchup, searched (NASA's CMR, Copernicus Data Space) and downloaded into the shared folder the cal/val datasets use too, then those captures matched again, so Validation compares HYPSO with the other satellites at the same matchups. Only for the satellites datasets/portal_matchups/calval.yaml of hypso-prod enables. At most 40 captures a night from 03:00, the newest first; a capture is searched again after 2 days, at most 5 times (they publish within days). Started by hand: the same.",
    "library": "The room the library takes (by kind, year and satellite) and each recorded product against its record (missing, another size, changed): names and sizes only, no file is read. Seconds; once a day by itself.",
}
FETCHES = {"places_1": ("HYPSO-1", "fetch_rate_1", "fetch_every_1"), "places_2": ("HYPSO-2", "fetch_rate_2", "fetch_every_2")}   # not in "all": they ask the capture servers
SATELLITES_A_NIGHT, SATELLITES_HOUR = 40, 3                     # the other satellites' files for the matchups (portal.validation --satellites)
NIGHT_END = 7                                                     # the nightly checksums start only before 07:00 (local time)
LAYOUT_EVERY_H = 24                        # the worker checks the library's folders once a day by itself
LAYOUT = ("layout", "layout_repair")      # exit 1: not in order (a finding, not a failure); the counts go to <reports>/layout.json
ALL = ("index", "servers", "sites", "places", "facts", "swaths", "renders", "provenance", "positions", "validation")          # "all": one after another


def free_gb() -> float:
    try:
        return next(int(line.split()[1]) / 1048576 for line in open("/proc/meminfo") if line.startswith("MemAvailable"))
    except (OSError, StopIteration):
        return 0.0


def reports_running() -> bool:
    """Is portal.reports making pages (it must not run twice)?"""
    for p in Path("/proc").glob("[0-9]*/cmdline"):
        try:
            argv = p.read_bytes().split(b"\0")
        except OSError:
            continue
        if b"portal.reports" in argv and argv[0].rsplit(b"/", 1)[-1].startswith(b"python"):
            return True
    return False


class Jobs:
    """The rescans. The server asks for one (``start``: checks, then a job in the outbox); the worker runs it (``run``) and
    keeps the state of each in ``<root>/portal/jobs.json``, which the server shows (``view``)."""

    def __init__(self, tree: Path, catalog: Path, reports: Path, logs: Path, python: str | None = None, root: Path | None = None):
        self.tree, self.catalog, self.reports, self.logs = Path(tree), Path(catalog), Path(reports), Path(logs)
        self.root = Path(root) if root else self.reports.parent
        venv = self.tree / ".venv/bin"
        self.python = python or (str(venv / "python") if (venv / "python").is_file() else sys.executable)
        self.lock, self.jobs = threading.Lock(), {}
        self.setting = lambda name: {"fetch_rate_1": 30, "fetch_rate_2": 30}.get(name, 0)      # the server sets the admins' settings

    def commands(self) -> dict[str, list[str]]:
        portal = lambda module, *rest: [self.python, "-m", f"portal.{module}", "--reports", str(self.reports), *rest]  # noqa: E731
        catalog = ["--catalog", str(self.catalog)]
        index = [str(Path(self.python).parent / "hypso-workflow-catalog")]
        yaml = str(self.tree / "datasets/index.yaml")
        layout = [str(Path(self.python).parent / "hypso-workflow-layout"), str(self.root / "library/captures"), str(self.reports / "library"),
                  str(self.reports / "swaths/library"), "--report", str(self.reports / "layout.json")]
        return {"index": [*index, "index", yaml], "reindex": [*index, "reindex", yaml], "servers": portal("server_captures"),
                "sites": [self.python, "-m", "portal.sites", str(self.tree / "hypso-calval/configs/sites.yaml"), *catalog, "--reports", str(self.reports)],
                "places": portal("places", *catalog), "facts": portal("facts", *catalog), "swaths": portal("swaths", *catalog), "renders": portal("renders", *catalog), "provenance": portal("provenance", *catalog), "positions": portal("positions", *catalog), "validation": ["nice", "-n", "10", self.python, "-m", "portal.validation", "--reports", str(self.reports)],
                "pages": portal("reports", *catalog, "--limit", "10"), "layout": layout, "layout_repair": [*layout, "--repair"],
                "library": ["nice", "-n", "19", "ionice", "-c3", self.python, "-m", "portal.library_usage", "--root", str(self.root), "--reports", str(self.reports)],
                "checksums": ["nice", "-n", "19", "ionice", "-c3", self.python, "-m", "portal.library_checksums", "--root", str(self.root), "--reports", str(self.reports)],
                "checksums_night": ["nice", "-n", "19", "ionice", "-c3", self.python, "-m", "portal.library_checksums", "--root", str(self.root), "--reports", str(self.reports),
                                    "--most-gb", str(max(1, int(self.setting("checksum_gb"))))],
                "ancillary_night": [self.python, "-m", "portal.ancillary_rerun", "--root", str(self.root), "--reports", str(self.reports), "--tree", str(self.tree),
                                    "--most", str(max(1, int(self.setting("ancillary_reruns"))))],
                "satellites_night": portal("validation", "--satellites", str(SATELLITES_A_NIGHT)),
                **{k: portal("server_places", "--satellite", sat, "--per-minute", str(max(1, int(self.setting(rate))))) for k, (sat, rate, _) in FETCHES.items()}}

    def states(self) -> dict:
        """{job: its state}: the worker's file, and "waiting" for those asked for and not taken yet."""
        try:
            out = json.loads((self.root / "portal" / "jobs.json").read_text())
        except (OSError, ValueError):
            out = {}
        for _, job in outbox.waiting(self.root):
            if job.get("kind") == "rescan" and out.get(job.get("name"), {}).get("state") != "running":
                out[job["name"]] = {"state": "waiting", "started": job.get("asked"), "ended": None, "now": "", "text": ""}
        return out

    def busy(self, name: str, states: dict) -> bool:
        running = lambda n: states.get(n, {}).get("state") in ("running", "waiting")  # noqa: E731
        both = {"checksums", "checksums_night"}                                  # they write the same file: one at a time
        return running(name) or (name != "all" and name in ALL and running("all")) or (name in both and any(running(n) for n in both))

    def start(self, name: str) -> str | None:
        """(the server) A reason why not, or None when the worker has it."""
        if name not in TITLES and name != "all":
            return "no such job"
        if name == "pages" and free_gb() < PAGE_MEMORY_GB:
            return f"not now: {free_gb():.0f} GB of memory free, pages need {PAGE_MEMORY_GB} GB (processing comes first)"
        if name == "pages" and reports_running():
            return "pages are being made already"
        if name == "layout_repair" and (why := self.not_idle()):
            return f"not now: {why}. The repair moves folders; it runs only when nothing else does"
        if not outbox.alive(self.root):
            return "the portal's worker is not running (python -m portal.worker): nothing can be started"
        with self.lock:
            if self.busy(name, self.states()):
                return "this is running already"
            outbox.put(self.root, "rescan", name=name)
        return None

    def not_idle(self) -> str | None:
        """Why folders must not be moved now (jobs in the queue, pages being made, a rescan running), or None."""
        queued = sorted((self.root / "queue").glob("*.job"))
        if queued:
            return f"{len(queued)} job(s) in the queue ({', '.join(p.stem.split('_', 2)[-1] for p in queued[:3])})"
        if reports_running():
            return "analysis pages are being made"
        states = self.states()
        running = [n for n in ("all", "index", "reindex", "pages", "layout") if states.get(n, {}).get("state") in ("running", "waiting")]
        return f"running: {', '.join(running)}" if running else None

    def claim(self, name: str) -> dict | None:
        """(the worker) Mark the job running, at once, before its thread starts (two jobs taken one after the other must
        not race); None when it is unknown or running already."""
        with self.lock:
            if (name not in TITLES and name != "all") or self.busy(name, self.jobs):
                return None
            job = self.jobs[name] = {"state": "running", "started": time.time(), "ended": None, "now": "", "text": ""}
            self._save()
            return job

    def finish(self, name: str, job: dict) -> None:
        """(the worker) Do a claimed job, in this thread; its state goes to jobs.json."""
        try:
            self._run(name, job)
        finally:
            with self.lock:
                self._save()

    def run(self, name: str) -> None:
        """(the worker) Claim and do the job in this thread."""
        if (job := self.claim(name)) is not None:
            self.finish(name, job)

    def _save(self) -> None:
        outbox.write_json(self.root / "portal" / "jobs.json", self.jobs)

    def _run(self, name: str, job: dict) -> None:
        failed = []
        self.logs.mkdir(parents=True, exist_ok=True)
        log = self.logs / f"{time.strftime('%Y%m%dT%H%M%S')}_{name}.log"
        env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}
        try:
            with open(log, "w") as out:
                for step in ALL if name == "all" else ("layout_repair", "reindex") if name == "layout_repair" else (name,):
                    job["now"] = step
                    with self.lock:
                        self._save()
                    out.write(f"== {step}\n")
                    out.flush()
                    done = subprocess.run(self.commands()[step], cwd=config.CODE, stdout=out, stderr=subprocess.STDOUT, env=env, timeout=(24 if step in ("checksums", "checksums_night", *FETCHES) else 6) * 3600)
                    if done.returncode and not (step in LAYOUT and done.returncode == 1):
                        failed.append(step)
        except (OSError, subprocess.TimeoutExpired) as error:
            failed.append(f"{job['now']}: {error}")
        try:
            lines = log.read_text(errors="replace").splitlines()
            job["text"] = "\n".join(lines[-8:])[-1500:]
        except OSError:
            pass
        job.update(state="failed" if failed else "done", ended=time.time(), now=", ".join(failed))

    def last(self, name: str) -> float | None:
        """When this was last done, also from the command line: the time of the file it writes."""
        file = {"index": self.catalog / "captures.json", "servers": "server_captures", "library": "library_usage", "checksums": "library_checksums", "all": None, "layout_repair": None, **{k: None for k in FETCHES}}.get(name, name)
        try:
            if name == "pages":                        # the walk of every page on the network disk: kept (pages_made)
                return pages_made(self.reports)[1]
            if name in ("reindex", "all", "checksums_night", "ancillary_night", "satellites_night", "layout_repair", *FETCHES) or file is None:
                logs = sorted(self.logs.glob(f"*_{name}.log"))
                return logs[-1].stat().st_mtime if logs else None
            return (file if isinstance(file, Path) else self.reports / f"{file}.json").stat().st_mtime
        except OSError:
            return None

    def due(self, now: float | None = None) -> list[str]:
        """(the worker) The fetches whose hours have passed (0 hours: only by hand); at night, a part of the checksums;
        once a day, the check of the library's folders (only reading; a repair is only by hand)."""
        now = time.time() if now is None else now
        hours = {**{k: int(self.setting(every)) for k, (_, _, every) in FETCHES.items()}, "library": int(self.setting("library_every"))}   # library_every: 24 h unless an admin changes it
        out = [k for k, h in hours.items() if h > 0 and self.jobs.get(k, {}).get("state") != "running" and (self.last(k) or 0) < now - h * 3600]
        if self.night_checksums(now):
            out.append("checksums_night")
        if self.night_ancillary(now):
            out.append("ancillary_night")
        if self.night_satellites(now):
            out.append("satellites_night")
        idle = lambda k: self.jobs.get(k, {}).get("state") != "running"  # noqa: E731
        if idle("layout") and idle("layout_repair") and (self.last("layout") or 0) < now - LAYOUT_EVERY_H * 3600:
            out.append("layout")                                          # the daily check of the library's folders (only reading)
        return out

    def night_checksums(self, now: float) -> bool:
        """A part of the checksums is due: set (GB a night above 0), from the hour set until 07:00 (local time), not run in the
        last 20 hours, neither checksum job running, and the queue not processing (they would share the disk)."""
        if int(self.setting("checksum_gb")) <= 0:
            return False
        start, hour = int(self.setting("checksum_hour")), time.localtime(now).tm_hour
        if not (start <= hour < NIGHT_END if start < NIGHT_END else hour >= start or hour < NIGHT_END):
            return False
        if self.busy("checksums_night", self.jobs) or (self.last("checksums_night") or 0) > now - 20 * 3600:
            return False
        return not queue_state(self.root)["queue_running"]

    def night_ancillary(self, now: float) -> bool:
        """The rerun of AC products without the day's ancillary data is due (TODO 178): set (captures a night above 0), from
        the hour set until 07:00 (local time), not run in the last 20 hours. Its reprocess waits in the queue by itself."""
        if int(self.setting("ancillary_reruns")) <= 0:
            return False
        start, hour = int(self.setting("ancillary_hour")), time.localtime(now).tm_hour
        if not (start <= hour < NIGHT_END if start < NIGHT_END else hour >= start or hour < NIGHT_END):
            return False
        return not self.busy("ancillary_night", self.jobs) and (self.last("ancillary_night") or 0) <= now - 20 * 3600

    def night_satellites(self, now: float) -> bool:
        """The other satellites' files for the matchups are due: from SATELLITES_HOUR until 07:00 (local time), not run in the
        last 20 hours, not running. Downloads only: the queue may run."""
        if not SATELLITES_HOUR <= time.localtime(now).tm_hour < NIGHT_END:
            return False
        return not self.busy("satellites_night", self.jobs) and (self.last("satellites_night") or 0) <= now - 20 * 3600

    def view(self) -> list[dict]:
        """(the server) Every job with its last run and its state."""
        states = self.states()
        return [{"name": n, "title": t, "about": DESCRIPTIONS.get(n, ""), "last": self.last(n), **{k: v for k, v in states.get(n, {"state": "", "started": None, "ended": None, "now": "", "text": ""}).items()}}
                for n, t in {"all": "Rescan everything (all below except pages, rebuild and the places from the servers)", **TITLES}.items()]


def queue_state(root: Path) -> dict:
    """hypso-prod's queue (queue.sh): running (its lock is held), paused (since when, by whom), the job it is at."""
    q = root / "queue"
    try:
        paused = (q / "paused").read_text().strip()
    except OSError:
        paused = ""
    running = False                       # from queue/.running (host, process group), never its lock: a test of the lock could
    try:                                  # keep a queue.sh run starting that moment from working
        host, group = (q / ".running").read_text().split()[:2]
        if host == socket.gethostname().split(".")[0] or host == socket.gethostname():
            os.kill(int(group), 0)
            running = True
    except (OSError, ValueError):
        pass
    try:
        current = (q / ".current").read_text().strip() if running else ""
    except OSError:
        current = ""
    return {"queue_running": running, "queue_paused": paused, "queue_current": current, "queue_stopping": (q / "stop-after-capture").exists()}


PRIORITY = {"0": "urgent", "1": "high", "9": "low", "z": "background"}      # z_: a library reprocess, after all others
JOB_NAME = re.compile(r"(?:([019z])_)?(\d{8}T\d{6})_")


def job_info(job: Path) -> dict | None:
    """One job file of queue.sh: what it runs (dataset, limit, pace), when it was added, its priority (the name's prefix)."""
    try:
        lines = job.read_text().splitlines() + ["", "", ""]
        st = job.stat()
    except OSError:                                      # taken up meanwhile
        return None
    m = JOB_NAME.match(job.name)
    try:                                                    # a name with an impossible time: no Added, the job still listed
        added = time.strftime("%Y-%m-%d %H:%M:%S", time.strptime(m[2], "%Y%m%dT%H%M%S")) if m else ""
    except ValueError:
        added = ""
    return {"file": job.name, "what": " ".join(x for x in lines if x and x != "0"), "dataset": lines[0], "limit": int(lines[1]) if lines[1].isdigit() else 0,
            "pace": lines[2], "priority": PRIORITY.get(m[1] if m else "", "normal"), "added": added, "changed": st.st_mtime}


def queue_info(root: Path, done: int = 500, log: int = 40) -> dict:
    """The queue's state, its jobs, the newest done and cleared ones (and how many there are) and the end of its log:
    {queue: [what], jobs: [job_info], done, cleared, done_total, cleared_total, log, queue_running, queue_paused, queue_current}."""
    q = root / "queue"
    jobs = [j for j in map(job_info, sorted(q.glob("*.job"))) if j]
    newest = lambda folder: [j for j in map(job_info, sorted(folder.glob("*.job"), key=lambda p: p.stat().st_mtime, reverse=True)[:done]) if j]   # noqa: E731
    try:
        tail = (q / "queue.log").read_text(errors="replace").splitlines()[-log:]
    except OSError:
        tail = []
    for j in jobs:
        j.update(job_detail(root, j))
    return {"queue": [j["what"] for j in jobs], "jobs": jobs, "done": newest(q / "done"), "cleared": newest(q / "cleared"),
            "done_total": sum(1 for _ in (q / "done").glob("*.job")), "cleared_total": sum(1 for _ in (q / "cleared").glob("*.job")), "log": tail, **queue_state(root)}


SECRETISH = re.compile(r"key|token|password|secret|credential", re.I)


def job_detail(root: Path, job: dict) -> dict:
    """What a waiting job will do, for its row in the queue: the dataset's workflow (hypso-prod's datasets/<name>/workflow.yaml,
    lines that look like credentials left out), how many captures it lists, and its last run."""
    name, out = job["dataset"], {"workflow": "", "captures": None, "last_run": None}
    if not re.fullmatch(r"[\w.-]{1,100}", name or ""):
        return out
    try:
        out["workflow"] = "\n".join(line for line in (config.tree() / "datasets" / name / "workflow.yaml").read_text(errors="replace").splitlines()[:60] if not SECRETISH.search(line))
    except OSError:
        pass
    try:
        out["captures"] = sum(1 for line in (root / "datasets" / name / "captures.txt").read_text(errors="replace").splitlines() if line.strip() and not line.startswith("#"))
    except OSError:
        pass
    try:
        r = dataset_run(root / "datasets" / name / "run.status")
        out["last_run"] = {k: r[k] for k in ("started", "ended", "state", "host", "steps")}
    except OSError:
        pass
    return out


RUN_START = re.compile(r"^(\S+ \S+) === (\S+) on (\S+)$")
RUN_STEP = re.compile(r"^(\S+ \S+) (\w[\w-]*)$")
RUN_RC = re.compile(r"^(\S+ \S+)\s+rc=(-?\d+)$")


def dataset_run(path: Path, current: str = "") -> dict:
    """The last run of a dataset from run_dataset.sh's ``run.status``: started, host, the steps with their return codes, the
    state (running: the queue is at it; finished, with errors or not; stopped: ended without finishing), the end of it."""
    text = path.read_text(errors="replace").splitlines()
    starts = [i for i, line in enumerate(text) if RUN_START.match(line)]
    block = text[starts[-1]:] if starts else text
    out = {"dataset": path.parent.name, "runs": len(starts), "started": "", "host": "", "steps": [], "ended": "", "changed": path.stat().st_mtime,
           "tail": block[-14:]}
    for line in block:
        if m := RUN_START.match(line):
            out["started"], out["host"] = m[1], m[3]
        elif line.endswith("=== finished"):
            out["ended"] = line[:19]
        elif m := RUN_RC.match(line):
            if out["steps"]:
                out["steps"][-1].update(rc=int(m[2]), end=m[1])
        elif m := RUN_STEP.match(line):
            out["steps"].append({"step": m[2], "start": m[1], "rc": None})
    bad = [s for s in out["steps"] if s["rc"] not in (None, 0)]
    out["state"] = ("running" if current == out["dataset"] else "finished with errors" if out["ended"] and bad else "finished" if out["ended"]
                    else "stopped")
    return out


_SLOW: dict = {}
_SLOW_LOCK = threading.Lock()


def slow(key, ttl: float, make):
    """A value that is slow to make (a walk of the library on the network disk): made once, then the last one at once while
    a thread makes it again when it is older than ttl seconds, so a page that shows it never waits for the walk again."""
    with _SLOW_LOCK:
        have = _SLOW.get(key)
        if have and (time.time() - have[0] < ttl or have[2]):
            return have[1]
        if have:
            have[2] = True

    def again():
        try:
            value = make()
            with _SLOW_LOCK:
                _SLOW[key] = [time.time(), value, False]
        except Exception:                                   # noqa: BLE001 - the last value stays, tried again next time
            with _SLOW_LOCK:
                _SLOW[key][2] = False
    if have:
        threading.Thread(target=again, daemon=True).start()
        return have[1]
    value = make()
    with _SLOW_LOCK:
        _SLOW[key] = [time.time(), value, False]
    return value



PAGES_EVERY = 60          # seconds: how old the count of analysis pages and the time of the newest may be before a walk again


def pages_made(reports: Path) -> tuple[int, float | None]:
    """The analysis pages: how many, and when the newest was written. One walk that stats every report.json on the network
    disk (half a second to seconds when the disk is busy), so it is kept: Administration and its Rescan tab never wait for it
    after the first time (slow: the last value at once, a thread walks again when it is older than PAGES_EVERY)."""
    def walk():
        times = [p.stat().st_mtime for p in capture_files(reports, "*", "report.json")]
        return len(times), max(times, default=None)
    return slow(("pages", Path(reports)), PAGES_EVERY, walk)


_COUNTS: dict = {}


def catalog_counts(catalog: Path) -> dict:
    """The catalog's captures, processed captures and build time, read from captures.json (7 MB) again only when the file
    changed (its time and size), not at each look at Administration."""
    path = Path(catalog) / "captures.json"
    st = path.stat()
    stamp = (st.st_mtime_ns, st.st_size)
    have = _COUNTS.get(path)
    if have and have[0] == stamp:
        return have[1]
    data = json.loads(path.read_text())
    counts = {"captures": len(data["captures"]), "processed": sum(bool(c["processed"]) for c in data["captures"]), "catalog": data.get("built", "")}
    _COUNTS[path] = (stamp, counts)
    return counts


def system(root: Path, catalog: Path, reports: Path) -> dict:
    """A picture of the processing and of the website; only reading."""
    beat = outbox.heartbeat(root)
    out: dict = {"worker": {**(beat or {}), "alive": outbox.alive(root)}, "memory_gb": round(free_gb(), 1), "disk_tb": None, "queue": [], "datasets": {}, "pages": 0, "captures": 0, "processed": 0, "catalog": ""}
    try:
        out["disk_tb"] = round(shutil.disk_usage(root).free / 1e12, 1)
        out["pages"] = pages_made(reports)[0]
        out.update(queue_info(root))
        current = next((j["dataset"] for j in out["jobs"] if j["file"] == out.get("queue_current")), "") if out.get("queue_running") else ""
        if out.get("queue_running") and not current and out.get("queue_current"):
            current = job_info(root / "queue" / out["queue_current"]) or {}
            current = current.get("dataset", "") if isinstance(current, dict) else ""
        out["runs"] = []
        for status in sorted((root / "datasets").glob("*/run.status")):
            try:
                out["runs"].append(dataset_run(status, current))
            except OSError:
                continue
            out["datasets"][status.parent.name] = out["runs"][-1]["tail"][-4:]
        out.update(catalog_counts(catalog))
        out["locked"] = slow(("locked", root), 20, lambda: sorted(p.parent.name for p in capture_files(root / "library", "captures", ".lock")))
        try:
            out["positions"] = json.loads((reports / "positions.json").read_text())      # portal.positions, after each capture (TODO 143)
        except (OSError, ValueError):
            out["positions"] = None
        try:
            out["library"] = json.loads((reports / "library_usage.json").read_text())   # portal.library_usage, once a day
        except (OSError, ValueError):
            out["library"] = None
        try:
            out["checksums"] = json.loads((reports / "library_checksums.json").read_text()).get("run")   # portal.library_checksums, by hand
        except (OSError, ValueError):
            out["checksums"] = None
    except (OSError, ValueError, KeyError) as error:
        out["note"] = str(error)
    try:                                                   # the last check of the library's folders (hypso-workflow-layout)
        out["layout"] = json.loads((reports / "layout.json").read_text())
    except (OSError, ValueError):
        out["layout"] = None
    return out
