"""A library reprocess (Administration, Processing; REPROCESS_PLAN.md in hypso-prod): every capture of the library again
with what it has now (its L1C releases and methods; hypso-workflow reprocess), overwriting its products. One at a time.

Its folder is ``<root>/reprocess/<N>``: captures.txt, workflow.yaml (processing.redo_before = its start, so stopping and
starting again goes on where it stopped), plan.json (the estimate), state (waiting, running, done, failed, cancelled; by
run_reprocess.sh), started_by. Its job in the queue is ``z_<time>_<pid>_reprocess-<N>.job``: after every other job, and it
gives way between captures to any job added before it (requests first). Progress is read from the captures' state.json:
a capture is done when its "finished" step is after the start.
"""
from __future__ import annotations

import calendar
import json
import os
import re
import statistics
import threading
import time
from pathlib import Path

from portal.common import outbox
from portal.web.accounts import AccountError

WORKFLOW = """# Library reprocess {id} of the portal; written by portal.web.reprocess. Each capture again with what it has.
dataset: reprocess-{id}
data_dir: {folder}
captures: {folder}/captures.txt
library: {root}/library
profile: {tree}/profiles/standard.yaml
processing:
  ac_config: {tree}/AC/ac_tools.yaml
  workers: {workers}
  redo_before: "{since}"
  up_to: {up_to}
{only}{georef}"""
#: Median seconds of a step when the library has too few of them to say (2026-12-11 medians).
FALLBACK_SECONDS = {"l1c": 78, "machi": 17, "dps": 6, "srem": 11, "ocsmart": 157, "polymer": 428, "acolite": 713}   # srem: wavescis 2026-12-05, 2026-12-31
ACTIVE = ("waiting", "running")
#: How far a reprocess goes (hypso-workflow processing.up_to): L1C files only, the corrections without L2B products, all.
LEVELS = {"L1C": "L1C only", "L2A": "Up to L2A", "L2": "Everything (L2A and L2B)"}
#: Georeferencing of a reprocess (hypso-workflow processing.georeferencing); a capture's labelled variants (.direct while the
#: library's default is auto) keep their kind whatever it is. None: the library's default.
GEOREF = {"auto": "Auto: indirect when the capture server has it, else direct", "indirect": "Indirect only: captures without it fail, direct L1C made again",
          "direct": "Direct: from position and attitude only (can be km off)"}
CACHE_S = 60


def _utc(t: float) -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


def _seconds(text: str) -> float:
    return calendar.timegm(time.strptime(text, "%Y-%m-%dT%H:%M:%SZ"))


class Reprocess:
    def __init__(self, tree: Path, root: Path, queue_control):
        self.tree, self.root = Path(tree), Path(root)
        self.queue_control = queue_control              # Runs.queue_control: queue.sh actions through the worker
        self.lock = threading.Lock()
        self.cached: dict[int, tuple[float, dict]] = {}
        self.scanned: tuple[float, dict] | None = None

    @property
    def base(self) -> Path:
        return self.root / "reprocess"

    def folder(self, n: int) -> Path:
        return self.base / str(int(n))

    def numbers(self) -> list[int]:
        return sorted(int(p.name) for p in self.base.glob("[0-9]*") if p.name.isdigit())

    def state(self, n: int) -> str:
        try:
            return (self.folder(n) / "state").read_text().strip()
        except OSError:
            return ""

    def active(self) -> int | None:
        return next((n for n in reversed(self.numbers()) if self.state(n) in ACTIVE), None)

    def job(self, n: int) -> str:
        return next((p.name for p in (self.root / "queue").glob(f"*_reprocess-{int(n)}.job")), "")

    # ---- what it would do
    def _scan(self) -> dict:
        """Every capture's done L1C and L2A steps (key, release) and the library's median step seconds (kept 60 s)."""
        now = time.time()
        if self.scanned and now - self.scanned[0] < CACHE_S:
            return self.scanned[1]
        steps_of, times = {}, {}
        for state_file in sorted((self.root / "library" / "captures").glob("*/*/*/state.json")):
            try:
                steps = json.loads(state_file.read_text())
            except (OSError, ValueError):
                continue
            done = [(k, v["settings"]["release"], v.get("time_utc") or "") for k, v in steps.items() if isinstance(v, dict) and v.get("status") == "done"
                    and (v.get("settings") or {}).get("release") and (k == "l1c" or k.startswith(("l1c.", "l2a.")))]
            for k, v in steps.items():
                if isinstance(v, dict) and v.get("status") == "done" and isinstance(v.get("seconds"), (int, float)):
                    times.setdefault(_kind(k), []).append(float(v["seconds"]))
            if done:
                steps_of[state_file.parent] = done
        median = {k: statistics.median(v) if len(v) >= 20 else FALLBACK_SECONDS.get(k, 60) for k, v in times.items()}
        out = {"steps_of": steps_of, "median": {**FALLBACK_SECONDS, **median},
               "library": sum(1 for _ in (self.root / "library" / "captures").glob("*/*/*/"))}
        self.scanned = (now, out)
        return out

    def versions(self) -> dict:
        """{capture: {method: [versions]}} from the reports' provenance.json (the versions its products were made with; two
        when its variants, e.g. direct and indirect, were made with different ones)."""
        try:
            caps = json.loads((self.root / "reports" / "provenance.json").read_text())["captures"]
        except (OSError, ValueError, KeyError):
            return {}
        return {name: {k: list(v) if isinstance(v, list) else [str(v)] for k, v in (c.get("values") or {}).items()} for name, c in caps.items()}

    def plan(self, up_to: str = "L2", methods: list[str] | None = None, which: dict | None = None) -> dict:
        """The captures a reprocess redoes and an estimate from the library's own median step times. As
        hypso-workflow's profiles_of_capture: up_to L1C redoes every L1C file; methods (only_methods) keeps those
        corrections and the L1C releases they use. which (TODO 171) narrows it: names (the captures of a dataset or a
        list), before (a day: only steps done before it), older (only corrections made with another version than the
        newest product of that correction in the library)."""
        if up_to not in LEVELS:
            raise AccountError(f"up_to: one of {', '.join(LEVELS)}")
        which = check_which(which)
        scan = self._scan()
        median = scan["median"]
        found: dict[str, int] = {}
        for steps in scan["steps_of"].values():
            for m in {_kind(k) for k, _, _ in steps if k.startswith("l2a.")}:
                found[m] = found.get(m, 0) + 1
        names, before = which.get("names"), which.get("before")
        versions = self.versions() if which.get("older") else {}
        newest: dict[str, tuple[str, str]] = {}                          # method: (time, version) of its newest product
        for folder, steps in scan["steps_of"].items():
            for k, _, t in steps:
                m = _kind(k)
                v = versions.get(folder.name, {}).get(m) or []
                if k.startswith("l2a.") and len(v) == 1 and t > newest.get(m, ("", ""))[0]:   # the newest product made with one version
                    newest[m] = (t, v[0])

        def wanted(folder, k, t) -> bool:
            if before and not t < before:
                return False
            if which.get("older") and k.startswith("l2a."):
                m = _kind(k)
                return m in newest and any(v != newest[m][1] for v in versions.get(folder.name, {}).get(m) or [""])
            return True
        if methods is not None:
            if not methods or set(methods) - set(found):
                raise AccountError(f"corrections: some of {', '.join(sorted(found))}")
        total = ocsmart = 0.0
        captures = []
        for folder, steps in scan["steps_of"].items():
            if names is not None and folder.name not in names:
                continue
            if up_to == "L1C":
                keep = [k for k, _, t in steps if not k.startswith("l2a.") and wanted(folder, k, t)]
            else:
                l2a = [(k, r) for k, r, t in steps if k.startswith("l2a.") and (methods is None or _kind(k) in methods) and wanted(folder, k, t)]
                if (before or which.get("older")) and not l2a:
                    continue
                used = {r for _, r in l2a}
                keep = [k for k, r, _ in steps if not k.startswith("l2a.") and (methods is None or r in used)] + [k for k, _ in l2a]
            if not keep:
                continue
            sat = _satellite(folder)
            if not sat:
                continue
            captures.append(f"{folder.name} {sat}")
            total += sum(median.get(_kind(k), 60) for k in keep)
            ocsmart += sum(median["ocsmart"] for k in keep if _kind(k) == "ocsmart")
        return {"captures": sorted(captures), "seconds": round(total), "ocsmart_seconds": round(ocsmart), "library": scan["library"],
                "median": {k: round(v) for k, v in median.items()}, "up_to": up_to, "methods": methods, "found": found,
                "which": {k: v for k, v in which.items() if k != "names"} | ({"captures_chosen": len(names)} if names is not None else {}),
                "newest": {m: v for m, (_, v) in newest.items()}}

    @staticmethod
    def hours(plan: dict, workers: int) -> float:
        """Wall-clock hours with this many workers: OC-SMART runs one at a time."""
        return max(plan["seconds"] / max(workers, 1), plan["ocsmart_seconds"]) / 3600

    # ---- start and stop
    def start(self, by: str, workers, up_to: str = "L2", methods: list[str] | None = None, georeferencing: str | None = None, which: dict | None = None) -> int:
        """methods None: every correction a capture has."""
        if not isinstance(workers, int) or not 1 <= workers <= 4:
            raise AccountError("workers: 1 to 4")
        if georeferencing is not None and georeferencing not in GEOREF:
            raise AccountError(f"georeferencing: one of {', '.join(GEOREF)}")
        if methods is not None and (not isinstance(methods, list) or not all(isinstance(m, str) and re.fullmatch(r"[a-z0-9_]+", m) for m in methods)):
            raise AccountError("corrections: a list of names")
        if not outbox.alive(self.root):
            raise AccountError("the portal's worker is not running (python -m portal.worker): nothing can be started now")
        for needed in ("run_reprocess.sh", "queue.sh", "profiles/standard.yaml"):
            if not (self.tree / needed).is_file():
                raise AccountError(f"{needed} is missing: the portal is not in a hypso-prod tree with library reprocessing")
        with self.lock:
            if self.active() is not None:
                raise AccountError(f"reprocess {self.active()} is not finished: stop it first")
            self.scanned = None                                          # a fresh look at the library
            plan = self.plan(up_to, methods, which)
            if not plan["captures"]:
                raise AccountError("no captures have anything to redo with these choices")
            n = (self.numbers() or [0])[-1] + 1
            folder, now = self.folder(n), time.time()
            folder.mkdir(parents=True)
            (folder / "captures.txt").write_text("\n".join(plan["captures"]) + "\n")
            (folder / "workflow.yaml").write_text(WORKFLOW.format(id=n, folder=folder, root=self.root, tree=self.tree, workers=workers, since=_utc(now),
                                                              up_to=up_to, only=f"  only_methods: [{', '.join(methods)}]\n" if methods and up_to != "L1C" else "",
                                                              georef=f"  georeferencing: {georeferencing}\n" if georeferencing else ""))
            (folder / "plan.json").write_text(json.dumps({**plan, "captures": len(plan["captures"]), "workers": workers, "hours": round(self.hours(plan, workers), 1),
                                                         "methods": methods if up_to != "L1C" else None, "georeferencing": georeferencing}))
            (folder / "started_by").write_text(f"{by}\n{_utc(now)}\n")
            (folder / "state").write_text("waiting\n")
            queue = self.root / "queue"
            queue.mkdir(parents=True, exist_ok=True)
            job = queue / f"z_{time.strftime('%Y%m%dT%H%M%S')}_{os.getpid()}_reprocess-{n}.job"
            part = job.with_suffix(".part")
            part.write_text(f"reprocess-{n}\n0\n\n")
            part.rename(job)
            outbox.put(self.root, "request", id=0, mode="queue")          # the worker starts queue.sh run (nothing if it runs)
            return n

    def stop(self, n: int, by: str) -> None:
        """Take it out: finished captures stay reprocessed. The running one is stopped first (queue.sh remove)."""
        with self.lock:
            if self.state(n) not in ACTIVE:
                raise AccountError("it is not waiting or running")
            (self.folder(n) / "cancel").write_text(f"stopped by {by}\n")
            job = self.job(n)
            if job:
                current = (self.root / "queue" / ".current").read_text().strip() if (self.root / "queue" / ".current").is_file() else ""
                self.queue_control("remove" if job == current else "clear", job)
            if self.state(n) == "waiting":
                (self.folder(n) / "state").write_text("cancelled\n")
            self.cached.pop(n, None)

    # ---- how it goes
    def status(self, n: int | None = None) -> dict | None:
        n = n if n is not None else (self.active() or (self.numbers() or [None])[-1])
        if n is None:
            return None
        now = time.time()
        hit = self.cached.get(n)
        if hit and now - hit[0] < CACHE_S and self.state(n) == hit[1]["state"]:
            return hit[1]
        folder = self.folder(n)
        try:
            by, started = (folder / "started_by").read_text().split("\n")[:2]
            names = [line.split()[0] for line in (folder / "captures.txt").read_text().splitlines() if line.strip()]
            plan = json.loads((folder / "plan.json").read_text())
        except (OSError, ValueError, IndexError):
            return None
        done, failed, busy, failures = [], 0, [], []
        library = self.root / "library" / "captures"
        for name in names:
            try:
                year, month = re.search(r"_(\d{4})-(\d\d)-\d\dT", name).groups()
                steps = json.loads((library / year / f"{year}_{month}" / name / "state.json").read_text())
            except (AttributeError, OSError, ValueError):
                continue
            after = {k: v for k, v in steps.items() if isinstance(v, dict) and (v.get("time_utc") or "") >= started}
            fin = after.get("finished")
            bad = [(k, v) for k, v in after.items() if v.get("status") == "failed"]
            if fin and fin.get("status") == "done":
                done.append(fin["time_utc"])
                if bad:
                    failed += 1
                    failures.append({"capture": name, "time": fin["time_utc"], "steps": [{"step": k, "why": str(v.get("error") or "")[:300]} for k, v in bad]})
            elif after:
                busy.append(name)
        done.sort()
        t0 = _seconds(started)
        recent = [t for t in done if _seconds(t) >= now - 6 * 3600]
        rate_all = len(done) / max((now - t0) / 3600, 1e-6) if done else 0.0
        rate_6h = len(recent) / min(6.0, max((now - t0) / 3600, 1e-6)) if recent else 0.0
        left = len(names) - len(done)
        rate = rate_6h or rate_all
        state = self.state(n)
        out = {"id": n, "state": state, "by": by, "started": started, "workers": plan.get("workers"), "up_to": plan.get("up_to") or "L2",
               "methods": plan.get("methods"), "georeferencing": plan.get("georeferencing"), "which": plan.get("which") or {}, "total": len(names), "done": len(done),
               "failed": failed, "left": left, "busy": busy[:8], "rate_6h": round(rate_6h, 2), "rate_all": round(rate_all, 2),
               "eta": _utc(now + left / rate * 3600) if rate and left and state in ACTIVE else None, "hours_planned": plan.get("hours"),
               "library": plan.get("library"), "last_done": done[-1] if done else None, "failures": sorted(failures, key=lambda f: f["time"])[-10:][::-1],
               "job": self.job(n), "ended": _utc((folder / "state").stat().st_mtime) if state in ("done", "failed", "cancelled") else None}
        self.cached[n] = (now, out)
        return out


def check_which(which) -> dict:
    """The narrowing of a reprocess: {names: [captures] or None, before: "YYYY-MM-DD" or None, older: bool, scope: text}."""
    which = which or {}
    if not isinstance(which, dict):
        raise AccountError("which: names, before, older")
    names, before = which.get("names"), which.get("before")
    if names is not None and (not isinstance(names, (list, set, tuple)) or not all(isinstance(n, str) for n in names)):
        raise AccountError("captures: a list of names")
    if before and (not isinstance(before, str) or not re.fullmatch(r"\d{4}-\d\d-\d\d", before)):
        raise AccountError("before: a day, YYYY-MM-DD")
    scope = which.get("scope") if isinstance(which.get("scope"), str) else ""
    return {"names": set(names) if names is not None else None, "before": before or None, "older": bool(which.get("older")), "scope": scope[:120]}


def _kind(step: str) -> str:
    """l1c.v31v2spec -> l1c, l2a.ocsmart.unmasked -> ocsmart."""
    return step.split(".")[1] if step.startswith("l2a.") else step.split(".")[0]


def _satellite(folder: Path) -> str:
    try:
        return json.loads((folder / "capture.json").read_text())["properties"].get("platform") or ""
    except (OSError, ValueError, KeyError, AttributeError):
        pass
    for f in folder.glob("HYPSO*_HSI.*.L1A*.nc"):
        return "HYPSO-1" if f.name.startswith("HYPSO1") else "HYPSO-2"
    return ""
