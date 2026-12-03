import json
import sys
import time

import pytest

from portal.common import outbox
from portal.web.accounts import Accounts
from portal.web.admin import Jobs
from portal.worker import Worker

OK = [sys.executable, "-c", "print('fine')"]
FAIL = [sys.executable, "-c", "raise SystemExit(3)"]


@pytest.fixture
def root(tmp_path):
    root = tmp_path / "root"
    (root / "catalog").mkdir(parents=True)
    (root / "reports").mkdir()
    (root / "catalog/footprints.json").write_text('{"features": []}')
    return root


def fake(jobs, monkeypatch):
    monkeypatch.setattr(jobs, "commands", lambda: {n: FAIL if n == "facts" else OK for n in ("index", "servers", "sites", "places", "facts", "swaths", "renders", "provenance", "pages")})


def wait(jobs, *names):
    for _ in range(300):
        state = {j["name"]: j for j in jobs.view()}
        if all(state[n]["state"] in ("done", "failed") for n in names):
            return state
        time.sleep(0.05)
    raise AssertionError(state)


def test_rescans_go_through_the_worker(root, tmp_path, monkeypatch):
    web = Jobs(tmp_path, root / "catalog", root / "reports", root / "logs/portal")
    assert web.start("nothing") == "no such job"
    assert "worker is not running" in web.start("index")
    worker = Worker(root / "catalog", root / "reports", tmp_path / "a.sqlite", tree=tmp_path)
    fake(worker.jobs, monkeypatch)
    worker.tick()                                                   # its heartbeat
    assert web.start("index") is None and web.start("all") is None
    assert web.start("index") == "this is running already"           # asked, not taken yet
    assert {j["name"]: j["state"] for j in web.view()}["index"] == "waiting"
    assert worker.take_outbox() == 2 and not outbox.waiting(root)
    state = wait(web, "index", "all")                                 # the server sees the worker's states
    assert state["index"]["state"] == "done" and "fine" in state["index"]["text"]
    assert state["all"]["state"] == "failed" and state["all"]["now"] == "facts"


def test_a_stopped_worker_leaves_no_running_job(root, tmp_path):
    outbox.write_json(root / "portal/jobs.json", {"swaths": {"state": "running", "started": 1, "ended": None, "now": "swaths", "text": ""}})
    Worker(root / "catalog", root / "reports", tmp_path / "a.sqlite", tree=tmp_path)
    state = json.loads((root / "portal/jobs.json").read_text())["swaths"]
    assert state["state"] == "failed" and state["now"] == "the worker was stopped"


def test_one_bad_part_does_not_stop_the_others(root, tmp_path):
    worker = Worker(root / "catalog", root / "reports", tmp_path / "a.sqlite", tree=tmp_path)
    (root / "catalog/footprints.json").unlink()                        # watching places fails
    outbox.put(root, "nonsense")
    worker.tick()
    assert outbox.alive(root) and not outbox.waiting(root)


def test_worker_command_status(root, tmp_path):
    from portal.worker import main
    assert main(["--reports", str(root / "reports"), "--status"]) == 1
    assert main(["--reports", str(root / "reports"), "--stop"]) == 0      # nothing to stop


def test_accounts_shared_with_the_server(root, tmp_path):
    people = Accounts(tmp_path / "a.sqlite")
    worker = Worker(root / "catalog", root / "reports", tmp_path / "a.sqlite", tree=tmp_path)
    assert worker.people.path == people.path
