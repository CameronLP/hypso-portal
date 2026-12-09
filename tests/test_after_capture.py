"""A capture whose processing finished: in the catalog and its analysis made at once (portal.worker.after)."""
import json
import sys
import time

from portal.common.paths import shard
from portal.worker.after import BUILDS, AfterCapture


class Jobs:
    python = sys.executable

    def __init__(self, root):
        self.jobs, self.root = {}, root

    def commands(self):     # each build notes that it ran
        return {n: [sys.executable, "-c", f"open({str(self.root / 'ran')!r}, 'a').write('{n}\\n')"] for n in BUILDS}


def capture(root, name, finished=None, flat=False, **steps):
    folder = root / "library/captures" / name if flat else (root / "library/captures").joinpath(*shard(name), name)   # YYYY/YYYY_MM, or flat (before the move)
    folder.mkdir(parents=True, exist_ok=True)
    state = {k: {"status": v, "time_utc": "2026-12-09T08:00:00Z"} for k, v in steps.items()}
    if finished:
        state["finished"] = {"status": "done", "time_utc": finished}
    (folder / "state.json").write_text(json.dumps(state))
    time.sleep(0.01)                                            # another mtime


def after(root, memory=True, busy=False):
    a = AfterCapture(root, Jobs(root), root / "reports", root / "catalog", lambda: memory, lambda: busy)
    return a


def finish(a):
    a.tick()
    for _ in range(200):
        if not a.busy.locked():
            break
        time.sleep(0.02)
    time.sleep(0.05)
    while a.busy.locked():
        time.sleep(0.02)


def ran(root):
    try:
        return (root / "ran").read_text().split()
    except FileNotFoundError:
        return []


def test_finished_captures_built_and_paged(tmp_path, monkeypatch):
    root = tmp_path
    pages = []
    monkeypatch.setattr(AfterCapture, "_run", lambda self, name, cmd, timeout: (pages.append(cmd[cmd.index("--capture") + 1:]) if name == "pages"
                                                                              else open(root / "ran", "a").write(name + "\n")) and 0)
    capture(root, "old_2026-01-01T00-00-00Z", finished="2026-01-01T01:00:00Z", flat=True)
    a = after(root)
    finish(a)
    assert ran(root) == [] and pages == []                     # the first look: the library as it is
    capture(root, "venice_2026-12-09T10-00-00Z", fetch="done", record="done", l1c="done")      # being processed
    finish(a)
    assert ran(root) == []
    capture(root, "venice_2026-12-09T10-00-00Z", "2026-12-09T09:00:00Z", fetch="done", record="done", l1c="done")
    finish(a)
    assert ran(root) == list(BUILDS) and pages == [["venice_2026-12-09T10-00-00Z"]]
    finish(a)
    assert ran(root) == list(BUILDS) and len(pages) == 1        # once per finish
    capture(root, "venice_2026-12-09T10-00-00Z", "2026-12-09T11:00:00Z", fetch="done", record="done", l1c="done")
    a2 = after(root, memory=False)                              # a new worker goes on from after.json; no memory now
    finish(a2)
    assert ran(root) == list(BUILDS) * 2 and len(pages) == 1 and a2.pages == ["venice_2026-12-09T10-00-00Z"]
    a2.enough_memory = lambda: True
    finish(a2)
    assert len(pages) == 2 and a2.pages == [] and json.loads((root / "portal/after.json").read_text())["pages"] == []


def test_made_again_when_an_admin_asks(tmp_path, monkeypatch):
    root, calls = tmp_path, []
    monkeypatch.setattr(AfterCapture, "_run", lambda self, name, cmd, timeout: calls.append((name, cmd[cmd.index("--capture") + 1:])) or 0)
    a = after(root, memory=False)
    finish(a)
    a.regenerate(["venice_2026-12-09T10-00-00Z"])
    finish(a)
    assert calls == [("renders", ["venice_2026-12-09T10-00-00Z", "--force"])] and a.redo_pages == ["venice_2026-12-09T10-00-00Z"]
    a.enough_memory = lambda: True
    finish(a)
    assert calls[-1] == ("pages", ["venice_2026-12-09T10-00-00Z", "--force"]) and a.redo_pages == []
