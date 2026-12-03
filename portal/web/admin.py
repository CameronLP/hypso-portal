"""What the admin page can start and show: a fixed list of jobs, one of each at a time, and the state of the system.

A job is a fixed command (nothing from the request gets into it), run by the Python of hypso-prod's ``.venv`` with its log in
``<root>/logs/portal``. Nothing here starts processing of captures.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
import time
from portal.common import config
from pathlib import Path

PAGE_MEMORY_GB = 26                        # as refresh.sh: processing starts a capture only with 20 GB free
TITLES = {"index": "Rescan the library (new and changed captures)", "reindex": "Rebuild the whole catalog", "servers": "List the captures on the HYPSO servers",
          "sites": "Matchup sites and tags", "places": "Place names (new places only)", "facts": "Quick facts", "swaths": "RGBs as recorded", "renders": "Pictures of products", "provenance": "How captures were processed",
          "pages": "Make analysis pages (at most 10)", "places_1": "Places of the captures on the HYPSO-1 server", "places_2": "Places of the captures on the HYPSO-2 server"}
FETCHES = {"places_1": ("HYPSO-1", "fetch_rate_1", "fetch_every_1"), "places_2": ("HYPSO-2", "fetch_rate_2", "fetch_every_2")}   # not in "all": they ask the capture servers
ALL = ("index", "servers", "sites", "places", "facts", "swaths", "renders", "provenance")          # "all": one after another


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
    def __init__(self, tree: Path, catalog: Path, reports: Path, logs: Path, python: str | None = None):
        self.tree, self.catalog, self.reports, self.logs = Path(tree), Path(catalog), Path(reports), Path(logs)
        venv = self.tree / ".venv/bin"
        self.python = python or (str(venv / "python") if (venv / "python").is_file() else sys.executable)
        self.lock, self.jobs = threading.Lock(), {}
        self.setting = lambda name: {"fetch_rate_1": 30, "fetch_rate_2": 30}.get(name, 0)      # the server sets the admins' settings

    def commands(self) -> dict[str, list[str]]:
        portal = lambda module, *rest: [self.python, "-m", f"portal.{module}", "--reports", str(self.reports), *rest]  # noqa: E731
        catalog = ["--catalog", str(self.catalog)]
        index = [str(Path(self.python).parent / "hypso-workflow-catalog")]
        yaml = str(self.tree / "datasets/index.yaml")
        return {"index": [*index, "index", yaml], "reindex": [*index, "reindex", yaml], "servers": portal("server_captures"),
                "sites": [self.python, "-m", "portal.sites", str(self.tree / "hypso-calval/configs/sites.yaml"), *catalog, "--reports", str(self.reports)],
                "places": portal("places", *catalog), "facts": portal("facts", *catalog), "swaths": portal("swaths", *catalog), "renders": portal("renders", *catalog), "provenance": portal("provenance", *catalog),
                "pages": portal("reports", *catalog, "--limit", "10"),
                **{k: portal("server_places", "--satellite", sat, "--per-minute", str(max(1, int(self.setting(rate))))) for k, (sat, rate, _) in FETCHES.items()}}

    def start(self, name: str) -> str | None:
        """A reason why not, or None when started."""
        if name not in TITLES and name != "all":
            return "no such job"
        if name == "pages" and free_gb() < PAGE_MEMORY_GB:
            return f"not now: {free_gb():.0f} GB of memory free, pages need {PAGE_MEMORY_GB} GB (processing comes first)"
        if name == "pages" and reports_running():
            return "pages are being made already"
        with self.lock:
            if self.jobs.get(name, {}).get("state") == "running" or (name != "all" and self.jobs.get("all", {}).get("state") == "running" and name in ALL):
                return "this is running already"
            job = self.jobs[name] = {"state": "running", "started": time.time(), "ended": None, "now": "", "text": ""}
        threading.Thread(target=self._run, args=(name, job), daemon=True).start()
        return None

    def _run(self, name: str, job: dict) -> None:
        failed = []
        self.logs.mkdir(parents=True, exist_ok=True)
        log = self.logs / f"{time.strftime('%Y%m%dT%H%M%S')}_{name}.log"
        env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}
        try:
            with open(log, "w") as out:
                for step in ALL if name == "all" else (name,):
                    job["now"] = step
                    out.write(f"== {step}\n")
                    out.flush()
                    done = subprocess.run(self.commands()[step], cwd=config.CODE, stdout=out, stderr=subprocess.STDOUT, env=env, timeout=6 * 3600)
                    if done.returncode:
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
        file = {"index": self.catalog / "captures.json", "servers": "server_captures", "all": None, **{k: None for k in FETCHES}}.get(name, name)
        try:
            if name == "pages":
                return max((p.stat().st_mtime for p in self.reports.glob("*/*/report.json")), default=None)
            if name in ("reindex", "all", *FETCHES) or file is None:
                logs = sorted(self.logs.glob(f"*_{name}.log"))
                return logs[-1].stat().st_mtime if logs else None
            return (file if isinstance(file, Path) else self.reports / f"{file}.json").stat().st_mtime
        except OSError:
            return None

    def due(self, now: float | None = None) -> list[str]:
        """The fetches whose hours have passed (0 hours: only by hand)."""
        now = time.time() if now is None else now
        return [k for k, (_, _, every) in FETCHES.items() if (h := int(self.setting(every))) > 0 and self.jobs.get(k, {}).get("state") != "running" and (self.last(k) or 0) < now - h * 3600]

    def schedule_forever(self, pause: float = 300) -> None:
        while True:
            for name in self.due():
                self.start(name)
            time.sleep(pause)

    def view(self) -> list[dict]:
        with self.lock:
            return [{"name": n, "title": t, "last": self.last(n), **{k: v for k, v in self.jobs.get(n, {"state": "", "started": None, "ended": None, "now": "", "text": ""}).items()}}
                    for n, t in {"all": "Rescan everything (all below except pages, rebuild and the places from the servers)", **TITLES}.items()]


def system(root: Path, catalog: Path, reports: Path) -> dict:
    """A picture of the processing and of the website; only reading."""
    out: dict = {"memory_gb": round(free_gb(), 1), "disk_tb": None, "queue": [], "datasets": {}, "pages": 0, "captures": 0, "processed": 0, "catalog": ""}
    try:
        out["disk_tb"] = round(shutil.disk_usage(root).free / 1e12, 1)
        out["pages"] = sum(1 for _ in reports.glob("*/*/report.json"))
        for job in sorted((root / "queue").glob("*.job")):
            lines = job.read_text().splitlines()
            out["queue"].append(" ".join(x for x in lines if x and x != "0"))
        for status in sorted((root / "datasets").glob("*/run.status")):
            out["datasets"][status.parent.name] = status.read_text().splitlines()[-4:]
        data = json.loads((catalog / "captures.json").read_text())
        out.update(captures=len(data["captures"]), processed=sum(bool(c["processed"]) for c in data["captures"]), catalog=data.get("built", ""))
        out["locked"] = [p.parent.name for p in (root / "library").glob("*/captures/*/.lock")]
    except (OSError, ValueError, KeyError) as error:
        out["note"] = str(error)
    return out
