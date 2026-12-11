"""Processing setup: the options of processing, the profile a request is processed with, and profiles saved by admins.

The options come from hypso-workflow (``python -m hypso_workflow.schema``), run with the hypso-prod tree's ``.venv``: the
portal's own Python has no hypso-workflow. A profile's text and capture names go to it on stdin, never into the command.

A processing request runs with one of:

- ``setup``: a profile of its own (YAML, made on the Processing setup page), written into the request's folder;
- ``profile``: a profile of ``<tree>/profiles`` by name (standard, full ...);
- neither: the profile standard, or, when the request asks for other methods or no masking, standard with those.

Priority (low, normal, high, urgent) orders the queue: the job's file name starts with it (queue.sh takes the first job
in name order; plain names are the datasets' jobs, normal). Urgent needs the permission ``urgent``.
"""
from __future__ import annotations

import json
import re
import subprocess
import threading
import time
from pathlib import Path

import yaml

from portal.web.accounts import AccountError

NAME = re.compile(r"[a-z0-9][a-z0-9_-]{0,39}")
PRIORITIES = ("low", "normal", "high", "urgent")
#: Before the queue's plain job names (normal), or after them.
PRIORITY_PREFIX = {"urgent": "0_", "high": "1_", "normal": "", "low": "9_"}
MAX_TEXT = 20000
CACHE_S = 300


class Setup:
    def __init__(self, tree: Path, root: Path, python: Path | None = None):
        self.tree, self.root = Path(tree), Path(root)
        self.python = Path(python) if python else self.tree / ".venv/bin/python"
        self.lock, self.cached = threading.Lock(), (0.0, None)

    def available(self) -> bool:
        return self.python.is_file()

    def _run(self, args: list[str], stdin: str = "") -> dict:
        if not self.available():
            raise AccountError("the processing options are not available here (no hypso-prod .venv)")
        try:
            done = subprocess.run([str(self.python), "-m", "hypso_workflow.schema", *args], input=stdin, capture_output=True,
                                  text=True, timeout=120, cwd=str(self.tree))
        except (OSError, subprocess.TimeoutExpired) as error:
            raise AccountError(f"the processing options could not be read: {error}") from None
        try:
            return json.loads(done.stdout)
        except ValueError:
            last = done.stderr.strip().splitlines()[-1:] or ["no answer"]
            raise AccountError(f"the processing options could not be read: {last[0][:300]}") from None

    def options(self) -> dict:
        """What a profile can say, with the profiles there are (cached a few minutes)."""
        with self.lock:
            at, value = self.cached
            if value is None or time.time() - at > CACHE_S:
                value = self._run(["options", "--profiles", str(self.tree / "profiles")])
                self.cached = (time.time(), value)
            return value

    @staticmethod
    def _text(text) -> str:
        if not isinstance(text, str) or len(text) > MAX_TEXT:
            raise AccountError(f"a processing setup is YAML text of at most {MAX_TEXT} characters")
        return text

    def check(self, text) -> dict:
        return self._run(["check"], self._text(text))

    def todo(self, text, names: list[str], up_to: str = "L2", georeferencing: str | None = None) -> dict:
        """{capture: the steps it still needs} for this profile (up to L2: its methods; up to L1C: its L1C); [] = done already.
        georeferencing indirect: also what was made with direct coordinates; another kind than the library default's: its
        labelled variants (.direct while the default is auto); None: the library's default."""
        out = self._run(["done", "--library", str(self.root / "library")], json.dumps({"profile": self._text(text), "names": names, **({"up_to": up_to} if up_to != "L2" else {}),
                                                                                       **({"georeferencing": georeferencing} if georeferencing else {})}))
        if not out.get("ok"):
            raise AccountError(f"the processing setup: {out.get('error')}")
        return out["todo"]

    def profile_text(self, name: str) -> str:
        if not isinstance(name, str) or not NAME.fullmatch(name):
            raise AccountError("no such profile")
        try:
            return (self.tree / "profiles" / f"{name}.yaml").read_text()
        except OSError:
            raise AccountError(f"no profile {name}") from None

    def profile_of(self, data: dict) -> tuple[str, str]:
        """(name, YAML) of the profile a request is processed with; name "" for one of its own (setup, or methods)."""
        if data.get("setup"):
            return "", data["setup"]
        if data.get("profile"):
            return data["profile"], self.profile_text(data["profile"])
        standard = self.profile_text("standard")
        base = yaml.safe_load(standard) or {}
        methods = sorted(data.get("methods") or [])
        mask = data.get("mask", True) is not False
        if mask and methods == sorted((m["method"] if isinstance(m, dict) else m) for m in base.get("methods") or []):
            return "standard", standard
        base["methods"] = [{"method": m, **({} if mask else {"masked": False})} for m in methods]
        return "", yaml.safe_dump(base, sort_keys=False)

    def methods_of(self, text: str) -> int:
        try:
            return len((yaml.safe_load(text) or {}).get("methods") or []) or 1
        except (yaml.YAMLError, AttributeError):
            return 1

    # ---- the profiles themselves (Processing setups page): who uses each, and changing or deleting the unused ones
    KEEP = ("standard",)                                 # the default of requests: never deleted

    def users_of(self, name: str) -> list[str]:
        """What would run with the profile: datasets of the tree (their workflow.yaml names it) and processing requests
        not finished yet (their workflow.yaml in <root>/requests/<id>/)."""
        target = f"profiles/{name}.yaml"
        out = []
        for wf in sorted((self.tree / "datasets").glob("*/workflow.yaml")):
            try:
                if target in wf.read_text():
                    out.append(f"dataset {wf.parent.name}")
            except OSError:
                pass
        for wf in sorted((self.root / "requests").glob("*/workflow.yaml")):
            try:
                state = (wf.parent / "state").read_text().strip() if (wf.parent / "state").exists() else ""
                if state not in ("done", "failed", "cancelled") and target in wf.read_text():
                    out.append(f"request {wf.parent.name}")
            except OSError:
                pass
        return out

    def profiles(self) -> list[dict]:
        """Every profile: name, its text, its description (the header comments), the methods, and what uses it."""
        out = []
        for path in sorted((self.tree / "profiles").glob("*.yaml")):
            try:
                text = path.read_text()
                data = yaml.safe_load(text) or {}
            except (OSError, yaml.YAMLError):
                continue
            about = " ".join(line.lstrip("# ").strip() for line in text.splitlines() if line.startswith("#"))
            methods = [m["method"] if isinstance(m, dict) else str(m) for m in (data.get("methods") or [])]
            out.append({"name": path.stem, "text": text, "about": about, "methods": methods, "changed": path.stat().st_mtime,
                        "used_by": self.users_of(path.stem), "kept": path.stem in self.KEEP})
        return out

    def _unused(self, name) -> Path:
        if not isinstance(name, str) or not NAME.fullmatch(name):
            raise AccountError("no such profile")
        path = self.tree / "profiles" / f"{name}.yaml"
        if not path.is_file():
            raise AccountError(f"no profile {name}")
        users = self.users_of(name)
        if users:
            raise AccountError(f"{name} is in use ({', '.join(users)}): save the change as a new profile instead")
        return path

    def _keep_old(self, path: Path, why: str) -> None:
        old = self.tree / "profiles" / ".old"
        old.mkdir(exist_ok=True)
        path.rename(old / f"{path.stem}.{time.strftime('%Y%m%dT%H%M%S')}.{why}.yaml")

    def change(self, name, text, about, by: str) -> None:
        """A new text for a profile that nothing uses; the old one is kept in profiles/.old/."""
        path = self._unused(name)
        checked = self.check(text)
        if not checked.get("ok"):
            raise AccountError(f"the processing setup: {checked.get('error')}")
        if not isinstance(about, str) or len(about) > 500:
            raise AccountError("the description: at most 500 characters")
        self._keep_old(path, "changed")
        self.save(name, text, about, by)

    def delete(self, name, by: str) -> None:
        """A profile that nothing uses, moved to profiles/.old/ (never standard)."""
        if name in self.KEEP:
            raise AccountError(f"{name} is the default of requests and cannot be deleted")
        self._keep_old(self._unused(name), "deleted")
        with self.lock:
            self.cached = (0.0, None)

    def save(self, name, text, about, by: str) -> None:
        """A new profile in the tree's profiles/ (never one there already: datasets and queued jobs use them)."""
        if not isinstance(name, str) or not NAME.fullmatch(name):
            raise AccountError("a profile name: lower-case letters, digits, '_' and '-', at most 40")
        if not isinstance(about, str) or len(about) > 500:
            raise AccountError("the description: at most 500 characters")
        path = self.tree / "profiles" / f"{name}.yaml"
        if path.exists():
            raise AccountError(f"there is a profile {name} already: choose another name")
        checked = self.check(text)
        if not checked.get("ok"):
            raise AccountError(f"the processing setup: {checked.get('error')}")
        head = ["# A processing profile; the file name is its name. Made with the portal's Processing setup by "
                f"{by} on {time.strftime('%Y-%m-%d')}."] + [f"# {line}" for line in about.strip().splitlines() if line.strip()]
        body = "\n".join(line for line in text.splitlines() if not line.startswith("#")).strip()
        part = path.with_suffix(".part")
        part.write_text("\n".join(head) + "\n" + body + "\n")
        part.rename(path)
        with self.lock:
            self.cached = (0.0, None)


def check_priority(user: dict, priority) -> str:
    if priority in (None, ""):
        return "normal"
    if priority not in PRIORITIES:
        raise AccountError("priority: " + ", ".join(PRIORITIES))
    if priority == "urgent" and "process_now" not in user["permissions"]:
        raise AccountError("the priority urgent needs the permission process_now: choose high")
    return priority
