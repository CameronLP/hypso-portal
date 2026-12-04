"""Processing of approved requests: the folder of a request, starting it now or through the queue, and following it.

Nothing from a request gets into a command: the only argument is the request's number; its captures are checked names in
``<root>/requests/<id>/captures.txt``, its ``workflow.yaml`` is written here. The scripts are hypso-prod's ``run_request.sh``
and ``queue.sh``. Every request is processed with the profile ``standard`` (OC-SMART, MACHI and DPS, masked).
"""
from __future__ import annotations

import fcntl
import json
import os
import subprocess
import threading
import time
from pathlib import Path

import yaml

from portal.web.accounts import CAPTURE, AccountError
from portal.common import outbox
from portal.web.admin import free_gb
from portal.common.paths import capture_folder

NOW_CAPTURES, NOW_MEMORY_GB, QUEUE_CAPTURES = 10, 26, 500
WORKFLOW = """# Request {id} of the portal; written by portal.runs.
dataset: requested
data_dir: {root}/datasets/requested
captures: {folder}/captures.txt
library: {root}/library
profile: {tree}/profiles/standard.yaml
processing:
  ac_config: {tree}/AC/ac_tools.yaml
  workers: 1
"""


class Runs:
    def __init__(self, tree: Path, root: Path, accounts, usage=None):
        self.tree, self.root, self.accounts, self.usage = Path(tree), Path(root), accounts, usage
        self.lock = threading.Lock()

    def folder(self, request: int) -> Path:
        return self.root / "requests" / str(int(request))

    def state(self, request: int) -> str:
        try:
            return (self.folder(request) / "state").read_text().strip()
        except OSError:
            return ""

    def progress(self, request: int) -> dict:
        """{capture: "done" | "failed" | "started" | "waiting"}."""
        out = {}
        try:
            lines = (self.folder(request) / "captures.txt").read_text().split("\n")
        except OSError:
            return out
        return {line.split()[0]: self.status(line.split()[0]) for line in lines if line.strip()}

    def status(self, name: str) -> str:
        """Of one capture in the library: "done" | "failed" | "started" | "waiting"."""
        try:
            # one folder per capture (hypso-workflow's one library); the folder per profile of before, until it is moved
            path = next((p for p in (capture_folder(self.root / "library/captures", name) / "state.json",
                                     capture_folder(self.root / "library/standard/captures", name) / "state.json") if p.is_file()),
                        capture_folder(self.root / "library/captures", name) / "state.json")
            steps = json.loads(path.read_text())
            statuses = {k: v.get("status") for k, v in steps.items()}
            return "failed" if "failed" in statuses.values() else "done" if statuses.get("record") == "done" else "started"
        except (OSError, ValueError, AttributeError):
            return "waiting"

    def prepare(self, request: dict) -> Path:
        """The request's folder, ready to run."""
        data = request["data"]
        if request["kind"] != "processing":
            raise AccountError("only processing requests can be started")
        if not data.get("mask", True):
            raise AccountError("unmasked processing needs a profile of its own: start it by hand")
        captures = data["captures"]
        if not captures or not all(CAPTURE.fullmatch(c) for c in captures):
            raise AccountError("the captures of this request are not valid")
        for needed in ("run_request.sh", "queue.sh", "profiles/standard.yaml"):
            if not (self.tree / needed).is_file():
                raise AccountError(f"{needed} is missing: the portal is not in a hypso-prod tree")
        folder = self.folder(request["id"])
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "captures.txt").write_text("\n".join(captures) + "\n")
        (folder / "workflow.yaml").write_text(WORKFLOW.format(id=int(request["id"]), root=self.root, folder=folder, tree=self.tree))
        (folder / "cancel").unlink(missing_ok=True)
        return folder

    def running_now(self) -> bool:
        return any((p / "mode").is_file() and (p / "mode").read_text() == "now" and self.state(p.name) == "running" for p in (self.root / "requests").glob("[0-9]*"))

    def start(self, request: dict, mode: str) -> None:
        """(the server) mode: now (beside the queue) or queue (after the jobs that wait). Checks, prepares the request's
        folder (and its queue job), then hands the start to the worker (``launch``)."""
        if not outbox.alive(self.root):
            raise AccountError("the portal's worker is not running (python -m portal.worker): nothing can be started now")
        with self.lock:
            number = len(request["data"].get("captures", []))
            if mode == "now":
                if number > NOW_CAPTURES:
                    raise AccountError(f"at most {NOW_CAPTURES} captures can be run at once: queue this one")
                if free_gb() < NOW_MEMORY_GB:
                    raise AccountError(f"not now: {free_gb():.0f} GB of memory free, {NOW_MEMORY_GB} GB needed beside the running processing. Queue it, or try later")
                if self.running_now():
                    raise AccountError("another request is running now: queue this one")
            elif mode != "queue":
                raise AccountError("start: now or queue")
            if number > QUEUE_CAPTURES:
                raise AccountError(f"at most {QUEUE_CAPTURES} captures in one request")
            if self.state(request["id"]) in ("waiting", "running"):
                raise AccountError("this request is waiting or running already")
            folder = self.prepare(request)
            (folder / "mode").write_text(mode)
            (folder / "state").write_text("running\n" if mode == "now" else "waiting\n")
            try:
                if mode == "queue":
                    queue = self.root / "queue"
                    queue.mkdir(parents=True, exist_ok=True)
                    name = f"request-{int(request['id'])}"
                    job = queue / f"{time.strftime('%Y%m%dT%H%M%S')}_{os.getpid()}_{name}.job"
                    part = job.with_suffix(".part")
                    part.write_text(f"{name}\n0\n\n")
                    part.rename(job)
                outbox.put(self.root, "request", id=int(request["id"]), mode=mode)
            except OSError as error:
                (folder / "state").write_text("failed\n")
                raise AccountError(f"could not be started: {error}") from None

    def launch(self, request: int, mode: str) -> None:
        """(the worker) Start what ``start`` prepared: run_request.sh beside the queue, or queue.sh, which does nothing when
        the queue runs already. Only the request's number goes into the command."""
        env = {**os.environ, "HYPSO_ROOT": str(self.root)}
        quiet = {"stdin": subprocess.DEVNULL, "stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL, "env": env, "start_new_session": True}
        try:
            if mode == "now":
                if self.state(request) != "running":           # cancelled or failed in between
                    return
                subprocess.Popen([str(self.tree / "run_request.sh"), str(int(request))], **quiet)
            elif mode == "queue":
                subprocess.Popen([str(self.tree / "queue.sh"), "run"], **quiet)
        except OSError as error:
            (self.folder(request) / "state").write_text("failed\n")
            print(f"request {int(request)} could not be started: {error}", flush=True)

    def cancel(self, request: int) -> None:
        """Only while it waits in the queue."""
        with self.lock:
            if self.state(request) != "waiting":
                raise AccountError("it is not waiting in the queue")
            (self.folder(request) / "cancel").touch()
            for job in (self.root / "queue").glob(f"*_request-{int(request)}.job"):
                job.unlink(missing_ok=True)
            (self.folder(request) / "state").write_text("cancelled\n")

    def died(self, request: int) -> bool:
        """Started beside the queue, but nobody holds its lock any more (a job of the queue is taken up again by queue.sh)."""
        folder = self.folder(request)
        try:
            if (folder / "mode").read_text() != "now" or time.time() - (folder / "state").stat().st_mtime < 120:
                return False
            with open(folder / ".run.lock", "a") as lock:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return False
        return True

    def units(self, request: dict) -> tuple[int, int]:
        """(processing units, captures) of a request: its captures not processed yet x the methods of the profile it runs with
        (captures already done, by an earlier try or for someone else, are not charged)."""
        captures = sum(self.status(c.split()[0]) != "done" for c in request["data"].get("captures", []))
        try:
            methods = len(yaml.safe_load((self.tree / "profiles/standard.yaml").read_text()).get("methods") or [])
        except (OSError, yaml.YAMLError, AttributeError):
            methods = 3
        return captures * max(methods, 1), captures

    def follow(self) -> None:
        """Bring the requests' status in line with their runs, and tell the people."""
        for r in self.accounts.requests():
            if r["kind"] != "processing" or r["status"] not in ("queued", "running"):
                continue
            if self.state(r["id"]) == "running" and self.died(r["id"]):
                (self.folder(r["id"]) / "state").write_text("failed\n")
            state, done = self.state(r["id"]), self.progress(r["id"])
            n = {k: sum(v == k for v in done.values()) for k in ("done", "failed")}
            if state == "running" and r["status"] == "queued":
                self.accounts.run_status(r["id"], "running", "")
            elif state in ("done", "failed"):
                good = n["done"] == len(done) and done
                self.accounts.run_status(r["id"], "done" if good else "failed", "" if good else f"{n['done']} of {len(done)} captures processed, {n['failed']} with a failed step")
                total = len(r["data"].get("captures", []))
                lost = total - n["done"]
                if lost > 0 and self.usage is not None:             # the captures that were not processed: given back
                    self.usage.refund_process(r["user"], lost, f"request {r['id']}", f"{lost} of {total} captures not processed")
            elif state == "cancelled":
                self.accounts.run_status(r["id"], "accepted", "taken out of the queue")
                if self.usage is not None:
                    self.usage.refund_process(r["user"], None, f"request {r['id']}", "taken out of the queue")

    def with_progress(self, requests: list[dict]) -> list[dict]:
        return [{**r, "progress": self.progress(r["id"])} if r["kind"] == "processing" and r["status"] in ("queued", "running", "done", "failed") else r for r in requests]
