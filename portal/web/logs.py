"""What the processing did, for admins: the steps of every capture (``state.json``), the runs of the datasets (``run.status``) and the log
files of the jobs. Only reads, except purge(), which deletes old log files of jobs when an admin has set a number of days."""
from __future__ import annotations

import json
import re
import time
from datetime import datetime, timezone
from pathlib import Path

from portal.common import failures
from portal.common.paths import capture_files

JOB = re.compile(r"(\d{8}T\d{6})_([A-Za-z0-9._-]+?)(?:_(\d+))?\.log")
FOLDER, TAIL, MOST = re.compile(r"\d{4}-\d{2}|portal"), 64 * 1024, 3000
BAD = re.compile(r" ERROR[ :]| CRITICAL[ :]|^Traceback", re.M)
_seen: dict = {}                                                       # path -> (mtime, value): a file is read again only when it has changed
_changed = False
STORE = "portal/states_cache.json"   # under the root: the states read, kept over a restart of portal.serve (TODO 149: 21 s to read them all over NFS)


def _cached(path: Path, read):
    global _changed
    try:
        stamp = path.stat().st_mtime_ns
    except OSError:
        return None
    if _seen.get(path, (None,))[0] != stamp:
        try:
            _seen[path] = (stamp, read(path))
            _changed = True
        except (OSError, ValueError, AttributeError):
            return None
    return _seen[path][1]


def _load(root: Path) -> None:
    """The states kept by an earlier server, once: each is still read again when its file changed since."""
    if _seen:
        return
    try:
        kept = json.loads((Path(root) / STORE).read_text())
    except (OSError, ValueError):
        return
    for name, (stamp, state, why) in kept.items() if isinstance(kept, dict) else ():
        _seen.setdefault(Path(name), (stamp, (state, why)))


def _keep(root: Path, paths) -> None:
    global _changed
    if not _changed:
        return
    _changed, path = False, Path(root) / STORE
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        new = path.with_name(f".{path.name}.{id(paths)}")
        new.write_text(json.dumps({str(p): [_seen[p][0], *_seen[p][1]] for p in paths if p in _seen and _seen[p][1] is not None}))
        new.replace(path)
    except OSError:
        pass


def _tail(path: Path) -> str:
    with open(path, "rb") as f:
        f.seek(0, 2)
        f.seek(max(0, f.tell() - TAIL))
        return f.read().decode("utf-8", "replace")


def _utc(local: str) -> str:
    """The local time of a log as UTC."""
    for pattern in ("%Y%m%dT%H%M%S", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(local, pattern).astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        except ValueError:
            continue
    return local


def _read_state(path: Path) -> tuple[dict, dict]:
    """A capture's state.json, and its failed steps explained (portal.common.failures)."""
    state = json.loads(path.read_text())
    failed = any(isinstance(v, dict) and v.get("status") == "failed" for v in state.values()) if isinstance(state, dict) else False
    return state, {x["step"]: x for x in failures.of_capture(path.parent)} if failed else {}


def _profile(path: Path) -> str:
    """The profile of a per-profile library of before (library/<profile>/captures/...), "" for the one library (library/captures/...)."""
    parts = path.parts
    i = len(parts) - 1 - parts[::-1].index("captures") if "captures" in parts else 0
    return "" if i < 2 or parts[i - 1] == "library" else parts[i - 1]


def steps(root: Path) -> list[dict]:
    """Every step of every capture, newest first; a failed one with why, in plain words."""
    out = []
    paths = [*capture_files(root, "library/captures", "state.json"), *capture_files(root, "library/*/captures", "state.json")]   # the one library; per profile, of before
    _load(root)
    for path in paths:
        state, why = _cached(path, _read_state) or ({}, {})
        for step, v in (state.items() if isinstance(state, dict) else ()):
            if not isinstance(v, dict):
                continue
            note = next((str(v[k]) for k in ("error", "reason", "message") if v.get(k)), "")
            if not note and v.get("valid_pixels") is not None:
                note = f"{v['valid_pixels']} valid pixels"
            if v.get("corrupted_pixels"):
                note += f"{', ' if note else ''}{v['corrupted_pixels']} corrupted pixels"
            row = {"time": str(v.get("time_utc", "")).replace("T", " ").rstrip("Z"), "capture": path.parent.name, "profile": _profile(path),
                   "step": step, "status": str(v.get("status", "")), "seconds": v.get("seconds"), "note": note[:500]}
            if step in why:
                row.update(why=why[step]["reason"], again=why[step]["again"])
            out.append(row)
    _keep(root, paths)
    return sorted(out, key=lambda r: r["time"], reverse=True)


def summary(root: Path, failures_shown: int = 8) -> dict:
    """For the overview: each step's counts (done, failed, skipped, other) and last time, and the latest failures."""
    by: dict = {}
    rows = steps(root)
    for r in rows:
        o = by.setdefault(r["step"], {"done": 0, "failed": 0, "skipped": 0, "other": 0, "last": ""})
        o[r["status"] if r["status"] in ("done", "failed", "skipped") else "other"] += 1
        o["last"] = max(o["last"], r["time"])
    return {"steps": by, "failures": [r for r in rows if r["status"] == "failed"][:failures_shown]}


def runs(root: Path) -> list[dict]:
    """The steps of the runs of datasets. A return code of 0 is what the script wrote, not a check of the results."""
    out = []
    for path in Path(root).glob("datasets/*/run.status"):
        last = None
        for line in _cached(path, lambda p: p.read_text().splitlines()) or []:
            when, text = line[:19], line[19:].strip()
            if text.startswith("rc=") and last:
                last |= {"end": _utc(when), "state": "ended" if text == "rc=0" else text}
                last["seconds"] = _between(last["start"], last["end"])
                last = None
            elif text:
                if last:                                              # the next began, or a new run, and this never ended
                    last["state"] = "stopped"
                    last = None
                if text.startswith("==="):
                    continue
                last = {"start": _utc(when), "end": "", "job": text, "dataset": path.parent.name, "state": "running", "seconds": None, "errors": None, "file": ""}
                out.append(last)
    return out


def _between(a: str, b: str):
    try:
        return int((datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds())
    except ValueError:
        return None


def files(root: Path) -> list[Path]:
    return [p for d in (Path(root) / "logs").glob("*") if d.is_dir() and FOLDER.fullmatch(d.name) for p in d.glob("*.log") if JOB.fullmatch(p.name) and not p.is_symlink()]


def jobs(root: Path, proc: Path = Path("/proc")) -> list[dict]:
    """The log files of jobs and the runs of datasets, newest first."""
    out = runs(root)
    for path in sorted(files(root), key=lambda p: p.name, reverse=True)[:MOST]:
        start, name, number = JOB.fullmatch(path.name).groups()
        errors = _cached(path, lambda p: len(BAD.findall(_tail(p))))
        if errors is None:
            continue
        tool, _, dataset = name.partition("_")
        end = datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        alive = bool(number) and _is_job(proc / number)
        start = _utc(start)
        out.append({"start": start, "end": "" if alive else end, "job": tool, "dataset": dataset, "state": "running" if alive else "errors in the log" if errors else "ended",
                    "seconds": None if alive else max(0, _between(start, end) or 0), "errors": errors, "file": f"{path.parent.name}/{path.name}"})
    return sorted(out, key=lambda r: r["start"], reverse=True)


def _is_job(folder: Path) -> bool:
    try:
        return b"hypso" in (folder / "cmdline").read_bytes()
    except OSError:
        return False


def read(root: Path, folder: str, name: str) -> str | None:
    """The end of one log file; None when there is no such file."""
    if not FOLDER.fullmatch(folder) or not JOB.fullmatch(name):
        return None
    path = Path(root) / "logs" / folder / name
    return _tail(path) if path.is_file() and not path.is_symlink() else None


def purge(root: Path, days: int, now: float | None = None) -> int:
    """Delete log files of jobs that have not changed for so many days (0: none). Never anything else."""
    if days < 1:
        return 0
    old, done = (time.time() if now is None else now) - days * 86400, 0
    for path in files(root):
        if path.stat().st_mtime < old:
            path.unlink(missing_ok=True)
            done += 1
    return done
