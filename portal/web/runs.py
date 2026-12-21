"""Processing of approved requests: the folder of a request, starting it now or through the queue, and following it.

Nothing from a request gets into a command: the only argument is the request's number; its captures are checked names in
``<root>/requests/<id>/captures.txt``, its ``workflow.yaml`` is written here. The scripts are hypso-prod's ``run_request.sh``
and ``queue.sh``. A request is processed with the profile it names, its own setup (``request-<id>.yaml`` in its folder),
or the profile ``standard`` (OC-SMART, MACHI and DPS, masked): see portal.web.setup. Its priority orders the queue.
"""
from __future__ import annotations

import fcntl
import json
import os
import re
import subprocess
import threading
import time
from pathlib import Path

import yaml

from portal.web.accounts import CAPTURE, AccountError
from portal.common import failures, outbox
from portal.web.admin import free_gb
from portal.common.paths import capture_folder
from portal.web.setup import PRIORITY_PREFIX, Setup

NOW_CAPTURES, NOW_MEMORY_GB, QUEUE_CAPTURES = 10, 26, 500
WORKFLOW = """# Request {id} of the portal; written by portal.runs.
dataset: requested
data_dir: {root}/datasets/requested
captures: {folder}/captures.txt
library: {root}/library
profile: {profile}
processing:
  ac_config: {tree}/AC/ac_tools.yaml
  workers: {workers}
{run}"""


def run_settings(data: dict) -> str:
    """The request's settings of the run (hypso-workflow RUN_SETTINGS) as lines of workflow.yaml's processing."""
    return ("  up_to: L1C\n" if data.get("up_to") == "L1C" else "") + \
        (f"  georeferencing: {data['georeferencing']}\n" if data.get("georeferencing") in ("auto", "indirect", "direct", "both") else "")   # as chosen, never left to a default that may change


# when hypso-workflow began to write the step "finished" (deployed 2026-12-10; first one 12:11 UTC): a state.json without it
# from after this is one still being processed
FINISHED_SINCE = "2026-12-10T12:00:00Z"

class Runs:
    def __init__(self, tree: Path, root: Path, accounts, usage=None):
        self.tree, self.root, self.accounts, self.usage = Path(tree), Path(root), accounts, usage
        self.lock = threading.Lock()
        self.setup = Setup(tree, root)

    def workers(self) -> int:
        """Captures of a request processed at once (an admin setting, 1 to 4); each worker needs 7 to 11 GB, OC-SMART runs one at a time."""
        try:
            return max(1, int(self.accounts.option("request_workers")))
        except (AttributeError, TypeError, ValueError):
            return 1

    def folder(self, request: int) -> Path:
        return self.root / "requests" / str(int(request))

    def mode(self, request: int) -> str:
        """How the request was started: queue (a job of the queue) or now (beside it); "" when not started."""
        try:
            return (self.folder(request) / "mode").read_text().strip()
        except OSError:
            return ""

    def state(self, request: int) -> str:
        try:
            return (self.folder(request) / "state").read_text().strip()
        except OSError:
            return ""

    def log_tail(self, request: int, most: int = 65536) -> str:
        """The end of a request's run log (run.log), for its person and who runs the queue: lines that look like
        credentials left out, this machine's home folder shown as ~."""
        return self.log_text(request, most=most)["log"]

    def log_text(self, request: int, start: int | None = None, most: int | None = 65536) -> dict:
        """Part of a request's run log, as log_tail cleans it: {"log", "start" (its first byte in the file), "size" (where
        the next read starts)}. start None: the last ``most`` bytes from a whole line (most None: all); start n: from byte
        n to the last whole line (only what was written since a read that ended at n; a log shorter than n, written
        again, from 0)."""
        from portal.web.admin import SECRETISH
        path = self.folder(request) / "run.log"
        try:
            with open(path, "rb") as f:
                f.seek(0, 2)
                size = f.tell()
                if start is not None:
                    begin = start if 0 <= start <= size else 0
                    f.seek(begin)
                    raw = f.read(8 << 20)
                    cut = raw.rfind(b"\n") + 1                  # whole lines only: the rest comes with the next read
                    raw, end = raw[:cut], begin + cut
                else:
                    begin = max(0, size - most) if most else 0
                    f.seek(begin)
                    raw, end = f.read(), size
        except OSError:
            return {"log": "", "start": 0, "size": 0}
        lines = raw.decode(errors="replace").split("\n")
        if start is None and begin > 0:                         # from the first whole line
            lines = lines[1:]
        home = str(Path.home())
        return {"log": "\n".join(line.replace(home, "~") for line in lines if not SECRETISH.search(line)), "start": begin, "size": end}

    def steps(self, request: int) -> dict[str, list[dict]]:
        """{capture: its steps of this run, in order: {"step", "status", "seconds"?}} from each capture's state.json."""
        since, out = self.since(request), {}
        for name in self.progress(request):
            try:
                steps = json.loads((self.capture_folder(name) / "state.json").read_text())
            except (OSError, ValueError):
                continue
            mine = sorted(((v.get("time_utc") or "", k, v) for k, v in steps.items() if isinstance(v, dict) and (v.get("time_utc") or "") >= since))
            out[name] = [{"step": k, "status": v.get("status", ""), **({"seconds": v["seconds"]} if isinstance(v.get("seconds"), (int, float)) else {})}
                         for _, k, v in mine]
        return out

    def progress(self, request: int) -> dict:
        """{capture: "done" | "partial" | "failed" | "started" | "waiting"}."""
        out = {}
        try:
            lines = (self.folder(request) / "captures.txt").read_text().split("\n")
        except OSError:
            return out
        since = self.since(request)
        return {line.split()[0]: self.status(line.split()[0], since) for line in lines if line.strip()}

    def since(self, request: int) -> str:
        """When the request was started (its workflow.yaml written, UTC as in state.json): steps before it are of other runs."""
        try:
            return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime((self.folder(request) / "workflow.yaml").stat().st_mtime))
        except OSError:
            return ""

    def capture_folder(self, name: str) -> Path:
        # one folder per capture (hypso-workflow's one library); the folder per profile of before, until it is moved
        here = (capture_folder(self.root / "library/captures", name), capture_folder(self.root / "library/standard/captures", name))
        return next((p for p in here if (p / "state.json").is_file()), here[0])

    def failures(self, request: int, raw: bool = False) -> dict[str, list[dict]]:
        """{capture: its failed steps explained (portal.common.failures)} of a request's failed captures; the raw
        error only for who answers requests (it has the machine's paths)."""
        out = {}
        for name, state in self.progress(request).items():
            if state in ("failed", "partial"):
                steps = failures.of_capture(self.capture_folder(name))
                out[name] = steps if raw else [{k: v for k, v in x.items() if k != "raw"} for x in steps]
        return out

    def status(self, name: str, since: str = "") -> str:
        """Of one capture in the library: "done" | "partial" | "failed" | "started" | "waiting". ``since``: the request's start; only
        its steps count (a capture done before it and processed again is "started" until its processing is over).

        Done: hypso-workflow's step "finished" (the last of a capture's processing). A record alone does not say it: one
        is written after the fetch and after each product. States from before "finished": the record written after
        every processing step, if older than FINISHED_SINCE (a record newer than that is one written after a product,
        with the processing still going on). Failed: a step failed (shown at once, while the others still run). Partial:
        processing finished and only atmospheric corrections failed (l2a.*, l2b.*) while another one was made: the capture
        has products, one method's are missing (the user, 2026-12-19: not "failed" when another AC succeeds)."""
        try:
            steps = json.loads((self.capture_folder(name) / "state.json").read_text())
            at = {k: (v.get("time_utc") or "") for k, v in steps.items()}
            ok = {k: v.get("status") for k, v in steps.items()}
        except (OSError, ValueError, AttributeError):
            return "waiting"
        mine = {k for k in steps if not at[k] or at[k] >= since}    # this run's steps (all without a since; a step without time counts)
        work = [k for k in steps if k not in ("fetch", "record", "images", "maps", "finished")]
        if "finished" in steps:
            finished = ok["finished"] == "done" and "finished" in mine
        else:                                       # states from before the "finished" step only: a record after the products
            finished = (ok.get("record") == "done" and "record" in mine and bool(work) and at["record"] < FINISHED_SINCE
                        and all(at[k] <= at["record"] for k in work))
        failed = [k for k in mine if ok[k] == "failed"]
        if failed:
            ac = lambda k: k.split(".")[0] in ("l2a", "l2b")                  # noqa: E731: an AC method's own step
            made = any(ac(k) and ok[k] == "done" for k in mine)
            return "partial" if finished and made and all(ac(k) for k in failed) else "failed"
        if finished:
            return "done"
        return "started" if any(k in mine for k in work) else "waiting"

    def prepare(self, request: dict) -> Path:
        """The request's folder, ready to run."""
        data = request["data"]
        if request["kind"] != "processing":
            raise AccountError("only processing requests can be started")
        captures = data["captures"]
        if not captures or not all(CAPTURE.fullmatch(c) for c in captures):
            raise AccountError("the captures of this request are not valid")
        for needed in ("run_request.sh", "queue.sh", "profiles/standard.yaml"):
            if not (self.tree / needed).is_file():
                raise AccountError(f"{needed} is missing: the portal is not in a hypso-prod tree")
        folder = self.folder(request["id"])
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "captures.txt").write_text("\n".join(captures) + "\n")
        name, text = self.setup.profile_of(data)
        profile = self.tree / "profiles" / f"{name}.yaml"
        if not name:                                     # its own: next to its workflow.yaml, named after the request
            profile = folder / f"request-{int(request['id'])}.yaml"
            profile.write_text(f"# The processing setup of request {int(request['id'])}; written by portal.runs.\n" + text)
        (folder / "workflow.yaml").write_text(WORKFLOW.format(id=int(request["id"]), root=self.root, folder=folder, tree=self.tree, profile=profile, workers=self.workers(),
                                                              run=run_settings(data)))
        (folder / "cancel").unlink(missing_ok=True)
        return folder

    def running_now(self) -> bool:
        return any((p / "mode").is_file() and (p / "mode").read_text() == "now" and self.state(p.name) == "running" for p in (self.root / "requests").glob("[0-9]*"))

    def start(self, request: dict, mode: str, by: str = "") -> None:
        """(the server) mode: now (beside the queue) or queue (after the jobs that wait). Checks, prepares the request's
        folder (and its queue job), then hands the start to the worker (``launch``)."""
        if not outbox.alive(self.root):
            raise AccountError("the portal's worker is not running (python -m portal.worker): nothing can be started now")
        with self.lock:
            number = len(request["data"].get("captures", []))
            if mode == "now":
                if number > NOW_CAPTURES:
                    raise AccountError(f"at most {NOW_CAPTURES} captures can be run at once: queue this one")
                need = NOW_MEMORY_GB + 10 * (self.workers() - 1)   # about 10 GB more for each further worker
                if free_gb() < need:
                    raise AccountError(f"not now: {free_gb():.0f} GB of memory free, {need} GB needed beside the running processing. Queue it, or try later")
                if self.running_now():
                    raise AccountError("another request is running now: queue this one")
            elif mode != "queue":
                raise AccountError("start: now or queue")
            if number > QUEUE_CAPTURES:
                raise AccountError(f"at most {QUEUE_CAPTURES} captures in one request")
            if self.state(request["id"]) in ("waiting", "running", "stopped"):
                raise AccountError("this request is in the queue or running already")
            folder = self.prepare(request)
            (folder / "mode").write_text(mode)
            (folder / "started_by").write_text(f"{by}\n{time.strftime('%Y-%m-%d %H:%M:%S')}\n")   # for the queue page
            (folder / "state").write_text("running\n" if mode == "now" else "waiting\n")
            try:
                if mode == "queue":
                    queue = self.root / "queue"
                    queue.mkdir(parents=True, exist_ok=True)
                    name = f"request-{int(request['id'])}"
                    first = PRIORITY_PREFIX.get(request["data"].get("priority", "normal"), "")
                    job = queue / f"{first}{time.strftime('%Y%m%dT%H%M%S')}_{os.getpid()}_{name}.job"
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

    def cancel(self, request: int, by: str = "") -> None:
        """Only while it waits in the queue, or was stopped in it (captures finished are kept). by: who took it out (told to
        its person)."""
        with self.lock:
            if self.state(request) not in ("waiting", "stopped"):
                raise AccountError("it is not waiting in the queue")
            (self.folder(request) / "cancel").write_text(f"taken out of the queue{f' by {by}' if by else ''}\n")
            for job in (self.root / "queue").glob(f"*_request-{int(request)}.job"):
                job.unlink(missing_ok=True)
            (self.folder(request) / "state").write_text("cancelled\n")

    def _current_job(self) -> str:
        """The job file queue.sh is at now: never renamed (queue.sh would take it as cleared and start it again)."""
        try:
            return (self.root / "queue" / ".current").read_text().strip()
        except OSError:
            return ""

    JOB_PREFIX = re.compile(r"((?:[019]_)?\d{8}T\d{6}_)(.+\.job)")

    def queue_move(self, job: str, where: str) -> list[str]:
        """A waiting job one place up or down, or next (first of the waiting ones). The queue takes jobs by name, so the
        job and those it passes swap their name's start (priority and time); the running job is never touched. The new order."""
        if where not in ("up", "down", "next", "last"):
            raise AccountError("move: up, down, next or last")
        q = self.root / "queue"
        with self.lock:
            current = self._current_job()
            waiting = [p.name for p in sorted(q.glob("*.job")) if p.name != current]
            if job not in waiting:
                raise AccountError("no such waiting job (the running one cannot be moved)")
            parts = [self.JOB_PREFIX.fullmatch(n) for n in waiting]
            if not all(parts):
                raise AccountError("a job in the queue has a name this cannot move")
            heads, tails = [m[1] for m in parts], [m[2] for m in parts]
            i = waiting.index(job)
            order = list(range(len(waiting)))
            j = {"up": max(i - 1, 0), "down": min(i + 1, len(order) - 1), "next": 0, "last": len(order) - 1}[where]
            order.insert(j, order.pop(i))
            new = [heads[k] + tails[order[k]] for k in range(len(order))]         # the k-th place keeps its name start
            if len(set(new)) != len(new):
                raise AccountError("two jobs would get the same name")
            moves = [(waiting[order[k]], new[k]) for k in range(len(order)) if waiting[order[k]] != new[k]]
            try:
                for old, _ in moves:                                             # out of the queue's sight first (not *.job)
                    (q / old).rename(q / (old + ".moving"))
            finally:
                for old, name in moves:
                    if (q / (old + ".moving")).exists():
                        (q / (old + ".moving")).rename(q / name)
            return new

    def queue_forget(self, where: str, jobs=None, older_days=None) -> int:
        """Done or taken-out jobs out of their list (the Processing queue page): moved to queue/forgotten/<where>/, not deleted.
        jobs: their file names, or None for the whole list; older_days: instead, those ended more than so many days ago.
        How many were moved."""
        if where not in ("done", "cleared"):
            raise AccountError("the list: done or cleared")
        folder = self.root / "queue" / where
        if older_days is not None:
            if not isinstance(older_days, int) or isinstance(older_days, bool) or not 1 <= older_days <= 3650:
                raise AccountError("older than: 1 to 3650 days")
            limit = time.time() - older_days * 86400
            names = [p.name for p in folder.glob("*.job") if p.stat().st_mtime < limit]
        elif jobs is None:
            names = [p.name for p in folder.glob("*.job")]
        elif isinstance(jobs, list) and len(jobs) <= 1000 and all(isinstance(j, str) and re.fullmatch(r"[0-9A-Za-z_.-]{1,200}\.job", j) for j in jobs):
            names = jobs
        else:
            raise AccountError("job files, as the list shows them")
        out = self.root / "queue" / "forgotten" / where
        out.mkdir(parents=True, exist_ok=True)
        n = 0
        with self.lock:
            for name in names:
                try:
                    (folder / name).rename(out / name)
                    n += 1
                except FileNotFoundError:
                    pass
        return n

    def started_by(self, request: int) -> tuple[str, str]:
        """(who, when) put the request into the queue or started it; ("", "") when not recorded (before this was kept)."""
        try:
            who, when = ((self.folder(request) / "started_by").read_text().splitlines() + ["", ""])[:2]
            return who, when
        except OSError:
            return "", ""

    def set_priority(self, request: int, priority: str) -> None:
        """Its job moved in the queue (renamed: the queue goes by name), while it waits."""
        with self.lock:
            current = self._current_job()
            for job in (self.root / "queue").glob(f"*_request-{int(request)}.job"):
                if job.name == current:                  # running: renaming it would make queue.sh run it again
                    continue
                bare = job.name.split("_", 1)[1] if job.name[:2] in {v for v in PRIORITY_PREFIX.values() if v} else job.name
                new = job.with_name(PRIORITY_PREFIX.get(priority, "") + bare)
                if new != job:
                    try:
                        job.rename(new)
                    except FileNotFoundError:            # taken up by the queue meanwhile
                        pass

    QUEUE_ACTIONS = ("pause", "pause-after", "stop", "resume", "clear", "remove")   # remove: the running job (stop, clear it, resume);
    # pause-after: no further capture (hypso-workflow stops between captures), the running job stays in the queue

    def queue_control(self, action, job=None) -> None:
        """(the server, admins) hypso-prod's queue: pause (the running job finishes), stop (now), resume, or clear a waiting
        job; checked here, done by the worker (``queue_launch``). Only these words and a job file there go into the command."""
        if action not in self.QUEUE_ACTIONS:
            raise AccountError("the queue: " + ", ".join(self.QUEUE_ACTIONS))
        if action in ("clear", "remove"):
            if not isinstance(job, str) or not re.fullmatch(r"[0-9A-Za-z_.-]{1,200}\.job", job) or not (self.root / "queue" / job).is_file():
                raise AccountError("no such job in the queue")
        else:
            job = None
        if not outbox.alive(self.root):
            raise AccountError("the portal's worker is not running (python -m portal.worker): nothing can be done now")
        if not (self.tree / "queue.sh").is_file():
            raise AccountError("queue.sh is missing: the portal is not in a hypso-prod tree")
        extra = {}
        if action == "remove":                           # only if paused before is it paused after
            extra["resume"] = not (self.root / "queue" / "paused").exists()
        outbox.put(self.root, "queue", action=action, **({"job": job} if job else {}), **extra)

    def queue_launch(self, action: str, job: str | None = None, resume: bool = False) -> None:
        """(the worker) queue.sh ACTION [JOB], in a thread of its own (stop waits for the job to end, up to a minute).
        remove: stop, clear JOB, and resume when the queue was not paused before."""
        if action not in self.QUEUE_ACTIONS or (job is not None and not re.fullmatch(r"[0-9A-Za-z_.-]{1,200}\.job", job)):
            print(f"queue: not done: {action} {job}", flush=True)
            return
        env = {**os.environ, "HYPSO_ROOT": str(self.root)}

        steps = [("stop", None), ("clear", job)] + ([("resume", None)] if resume else []) if action == "remove" else [(action, job)]

        def run():
            for step, arg in steps:
                try:
                    done = subprocess.run([str(self.tree / "queue.sh"), step, *([arg] if arg else [])], stdin=subprocess.DEVNULL,
                                          capture_output=True, text=True, timeout=180, env=env)
                    print(f"queue {step}{' ' + arg if arg else ''}: {(done.stdout + done.stderr).strip()}", flush=True)
                    if done.returncode:
                        return
                except (OSError, subprocess.TimeoutExpired) as error:
                    print(f"queue {step}: {error}", flush=True)
                    return
        threading.Thread(target=run, daemon=True, name=f"queue {action}").start()

    def in_queue(self) -> list[int]:
        """The processing requests that wait or run in the queue (not those run beside it)."""
        out = []
        for r in self.accounts.requests():
            if r["kind"] == "processing" and r["status"] in ("queued", "running"):
                try:
                    if (self.folder(r["id"]) / "mode").read_text() == "queue":
                        out.append(r["id"])
                except OSError:
                    pass
        return out

    def cleared(self, request: int) -> bool:
        """Waiting for the queue (or stopped in it), but its job is not there any more (cleared), for a minute already (not
        just being queued)."""
        folder = self.folder(request)
        try:
            if (folder / "mode").read_text() != "queue" or self.state(request) not in ("waiting", "stopped") or time.time() - (folder / "state").stat().st_mtime < 60:
                return False
        except OSError:
            return False
        return not any((self.root / "queue").glob(f"*_request-{int(request)}.job"))

    def locked(self, request: int) -> bool:
        """Whether a run holds the request's lock (run_request.sh, flock on .run.lock). Read from /proc/locks, so the lock is
        never taken here: taking it, even for a moment, could make a run that starts then give up ("already running")."""
        try:
            st = (self.folder(request) / ".run.lock").stat()
        except OSError:
            return False
        try:
            locks = Path("/proc/locks").read_text()
        except OSError:                                         # not Linux: try the lock itself
            try:
                with open(self.folder(request) / ".run.lock", "a") as lock:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                return False
            except OSError:
                return True
        dev = f"{os.major(st.st_dev):02x}:{os.minor(st.st_dev):02x}:{st.st_ino}"
        return any(len(f) > 5 and f[5] == dev for f in (line.split() for line in locks.splitlines()))

    def died(self, request: int) -> bool:
        """Its state says running but no run holds its lock: the run was stopped or killed (queue.sh stop kills the job and keeps
        it in the queue; it is taken up again when the queue is resumed). Started beside the queue: two minutes old at least."""
        folder = self.folder(request)
        try:
            if self.state(request) != "running" or (self.mode(request) != "queue" and time.time() - (folder / "state").stat().st_mtime < 120):
                return False
        except OSError:
            return False
        return not self.locked(request)

    def units(self, request: dict) -> tuple[int, int]:
        """(processing units, captures) of a request: its captures not processed yet x the methods of the profile it runs with
        (twice with georeferencing both)
        (captures already done, by an earlier try or for someone else, are not charged)."""
        captures = sum(self.status(c.split()[0]) != "done" for c in request["data"].get("captures", []))
        twice = 2 if request["data"].get("georeferencing") == "both" else 1     # both: each capture's L1 and methods twice
        if request["data"].get("up_to") == "L1C":                      # the L1 only: one unit a capture
            return captures * twice, captures
        try:
            methods = self.setup.methods_of(self.setup.profile_of(request["data"])[1])
        except (AccountError, OSError, yaml.YAMLError, AttributeError):
            methods = 3
        return captures * max(methods, 1) * twice, captures

    def follow(self) -> None:
        """Bring the requests' status in line with their runs, and tell the people."""
        for r in self.accounts.requests():
            if r["kind"] != "processing" or r["status"] not in ("queued", "running"):
                continue
            if self.died(r["id"]):                             # stopped in the queue (queue.sh stop) or, beside it, failed
                (self.folder(r["id"]) / "state").write_text("stopped\n" if self.mode(r["id"]) == "queue" else "failed\n")
            if self.cleared(r["id"]):                          # its job taken out of the queue (queue.sh clear): as cancelled
                (self.folder(r["id"]) / "cancel").write_text("taken out of the queue (cleared from the processing queue)\n")
                (self.folder(r["id"]) / "state").write_text("cancelled\n")
            state, done = self.state(r["id"]), self.progress(r["id"])
            n = {k: sum(v == k for v in done.values()) for k in ("done", "partial", "failed")}
            if state == "running" and r["status"] == "queued":
                self.accounts.run_status(r["id"], "running", "")
            elif state in ("done", "failed"):
                good = n["done"] == len(done) and done
                made = n["done"] + n["partial"]                          # a partial capture is processed, one AC method missing
                status = "done" if good else "partial" if made else "failed"       # partial: some processed, the others not
                failed = self.failures(r["id"]) if n["failed"] or n["partial"] else {}
                why = failures.summary(failed)
                reasons = {c: "; ".join(f"{x['name']}: {x['reason']}" for x in steps) for c, steps in failed.items() if steps}
                note = f"{made} of {len(done)} captures processed" + (f", {n['partial']} of them without every AC method" if n["partial"] else "") \
                    + (f", {n['failed']} with a failed step" if n["failed"] else "")
                self.accounts.run_status(r["id"], status, "" if good else note + (f". Why: {why}" if why else ""), reasons)
                total = len(r["data"].get("captures", []))
                lost = total - made
                if lost > 0 and self.usage is not None:             # the captures that were not processed: given back
                    self.usage.refund_process(r["user"], lost, f"request {r['id']}", f"{lost} of {total} captures not processed")
            elif state == "waiting" and r["status"] == "running":     # stopped between captures (queue.sh pause-after)
                self.accounts.run_status(r["id"], "queued", "paused between captures: it goes on with the others when the queue is resumed")
            elif state == "stopped" and r["status"] == "running":     # stopped in the middle of a capture (queue.sh stop)
                self.accounts.run_status(r["id"], "queued", "stopped: it goes on where it stopped when the queue is resumed (captures finished are kept)")
            elif state == "cancelled":
                try:
                    why = (self.folder(r["id"]) / "cancel").read_text().strip() or "taken out of the queue"
                except OSError:
                    why = "taken out of the queue"
                self.accounts.run_status(r["id"], "accepted", why)
                if self.usage is not None:
                    self.usage.refund_process(r["user"], None, f"request {r['id']}", "taken out of the queue")

    def pages_due(self) -> list[tuple[dict, list[str]]]:
        """Requests that asked for analysis pages (pages), ended, and whose pages are not made yet: (request, its captures
        that were processed). Marked in the request's folder (pages: started, done or failed) so each is made once."""
        out = []
        for r in self.accounts.requests():
            if r["kind"] != "processing" or r["status"] not in ("done", "partial", "failed") or not r["data"].get("pages") or (self.folder(r["id"]) / "pages").exists():
                continue
            done = sorted(c for c, k in self.progress(r["id"]).items() if k == "done")
            if done:
                out.append((r, done))
            else:
                (self.folder(r["id"]) / "pages").write_text("none: no capture was processed\n")
        return out

    def with_progress(self, requests: list[dict], raw: bool = False) -> list[dict]:
        """The requests with what became of each capture (progress), and why the failed ones failed (failures)."""
        out = []
        for r in requests:
            if r["kind"] == "processing" and r["status"] in ("queued", "running", "done", "partial", "failed"):
                r = {**r, "progress": self.progress(r["id"])}
                if {"failed", "partial"} & set(r["progress"].values()):
                    r["failures"] = self.failures(r["id"], raw)
            out.append(r)
        return out
