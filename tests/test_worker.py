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


@pytest.fixture(autouse=True)
def no_celestrak(monkeypatch):
    """The worker's orbit elements part (tle) asks CelesTrak: not from the tests."""
    calls = []
    monkeypatch.setattr("portal.build.tle.main", lambda argv=None, **k: calls.append(argv) or 0)
    return calls


def fake(jobs, monkeypatch):
    monkeypatch.setattr(jobs, "commands", lambda: {n: FAIL if n == "facts" else OK for n in ("index", "servers", "sites", "places", "facts", "swaths", "renders", "provenance", "positions", "validation", "pages", "layout", "library")})   # every step of "all" and the daily ones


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


def test_layout_jobs(root, tmp_path, monkeypatch):
    import portal.web.admin as admin
    monkeypatch.setattr(admin, "reports_running", lambda: False)        # (refresh.sh may make pages on this machine)
    jobs = Jobs(tmp_path, root / "catalog", root / "reports", root / "logs/portal", root=root)
    cmd = jobs.commands()
    assert cmd["layout"][0].endswith("hypso-workflow-layout") and cmd["layout"][-2:] == ["--report", str(root / "reports/layout.json")]
    assert cmd["layout_repair"] == [*cmd["layout"], "--repair"]
    (root / "queue").mkdir()
    (root / "queue/20261204T120000_1_frohavet.job").write_text("frohavet\n0\n")
    assert "queue" in jobs.start("layout_repair")                       # never while the queue has jobs
    (root / "queue/20261204T120000_1_frohavet.job").unlink()
    assert jobs.not_idle() is None
    ran = []
    NOT_IN_ORDER = [sys.executable, "-c", "raise SystemExit(1)"]
    monkeypatch.setattr(jobs, "commands", lambda: {"layout_repair": NOT_IN_ORDER, "reindex": OK, "layout": NOT_IN_ORDER})
    jobs.run("layout")
    assert jobs.jobs["layout"]["state"] == "done"                       # exit 1 is a finding, not a failure
    jobs.run("layout_repair")
    assert jobs.jobs["layout_repair"]["state"] == "done" and "== reindex" in jobs.jobs["layout_repair"]["text"]
    (root / "reports/layout.json").write_text(json.dumps({"in_order": True, "roots": {}, "checked": "2026-12-04T12:00:00Z"}))
    from portal.web.admin import system
    assert system(root, root / "catalog", root / "reports")["layout"]["in_order"] is True


def test_checksums_a_part_each_night(tmp_path, monkeypatch):
    """TODO 138: from the hour set until 07:00, once in 20 hours, not while the queue processes, never beside the full run."""
    import portal.web.admin as admin
    j = Jobs(tmp_path, tmp_path, tmp_path, tmp_path / "logs")
    hour = lambda h: time.mktime((2026, 12, 9, h, 30, 0, 0, 0, -1))  # noqa: E731   (local time)
    assert "checksums_night" not in j.due(hour(3))                           # 0 GB at first: off
    j.setting = lambda k: {"checksum_gb": 80, "checksum_hour": 2}.get(k, 0)
    monkeypatch.setattr(admin, "queue_state", lambda root: {"queue_running": False})
    assert "checksums_night" in j.due(hour(3)) and "checksums_night" not in j.due(hour(1)) and "checksums_night" not in j.due(hour(8))
    assert j.commands()["checksums_night"][-2:] == ["--most-gb", "80"]
    j.setting = lambda k: {"checksum_gb": 80, "checksum_hour": 23}.get(k, 0)    # across midnight
    assert "checksums_night" in j.due(hour(23)) and "checksums_night" in j.due(hour(4)) and "checksums_night" not in j.due(hour(12))
    monkeypatch.setattr(admin, "queue_state", lambda root: {"queue_running": True})
    assert "checksums_night" not in j.due(hour(4))                            # the queue is processing
    monkeypatch.setattr(admin, "queue_state", lambda root: {"queue_running": False})
    j.jobs["checksums"] = {"state": "running"}
    assert "checksums_night" not in j.due(hour(4)) and j.busy("checksums_night", j.jobs)
    j.jobs.clear()
    (tmp_path / "logs").mkdir()
    assert "checksums_night" in j.due(hour(4))
    (tmp_path / "logs" / "x_checksums_night.log").write_text("")             # ran now, hours before 04:30 tomorrow
    assert "checksums_night" not in j.due(hour(4))


def test_damaged_files_are_told_to_the_admins_once(root, tmp_path):
    w = Worker(root / "catalog", root / "reports", tmp_path / "a.sqlite", tree=tmp_path)
    (root / "portal").mkdir(exist_ok=True)
    boss = w.people.user(w.people.join(w.people.invite("boss", "admin"), "a long password"))
    run = {"started": "2026-12-09T02:00:00Z", "done": True, "checked": 40, "differs": ["a/x.nc"], "missing": [], "unreadable": []}
    (root / "reports" / "library_checksums.json").write_text(json.dumps({"run": run}))
    assert w.checksum_news() is True
    m = w.people.inbox(boss)
    assert len(m) == 1 and m[0]["kind"] == "library" and "1 differ from their record of 40" in m[0]["text"] and m[0]["link"] == "#/admin/system"
    assert w.checksum_news() is False and len(w.people.inbox(boss)) == 1      # the same run: not again
    (root / "reports" / "library_checksums.json").write_text(json.dumps({"run": {**run, "started": "2026-12-10T02:00:00Z", "differs": []}}))
    assert w.checksum_news() is False and len(w.people.inbox(boss)) == 1      # a clean run: nothing to tell


def test_orbit_elements_every_six_hours(root, tmp_path, no_celestrak):
    worker = Worker(root / "catalog", root / "reports", tmp_path / "a.sqlite", tree=tmp_path)
    worker.tick(now=1_000_000)
    worker.tick(now=1_000_000 + 3600)
    for _ in range(100):
        if no_celestrak:
            break
        time.sleep(0.02)
    assert no_celestrak == [["--reports", str(root / "reports")]]       # once, in its own thread
    worker.tick(now=1_000_000 + 6 * 3600)
    for _ in range(100):
        if len(no_celestrak) == 2:
            break
        time.sleep(0.02)
    assert len(no_celestrak) == 2


def test_administration_does_not_walk_the_pages_or_read_the_catalog_each_time(root, monkeypatch):
    """Opening Administration walked every report.json for the Rescan tab's "last" of the pages (seconds on the busy network
    disk) and read captures.json (7 MB) each time: the walk is kept (one for the count and the newest), the counts are read
    again only when captures.json changed."""
    from portal.web import admin
    page = root / "reports/library/2026/2026_12/a_2026-12-01T00-00-00Z/report.json"
    page.parent.mkdir(parents=True)
    page.write_text("{}")
    (root / "catalog/captures.json").write_text(json.dumps({"built": "2026-12-27T00:00:00Z", "captures": [{"processed": True}, {"processed": False}]}))
    jobs = Jobs(root, root / "catalog", root / "reports", root / "logs")
    walks = []
    real = admin.capture_files
    monkeypatch.setattr(admin, "capture_files", lambda *a: walks.append(a[1:]) or real(*a))
    s = admin.system(root, root / "catalog", root / "reports")
    assert (s["pages"], s["captures"], s["processed"], s["catalog"]) == (1, 2, 1, "2026-12-27T00:00:00Z")
    assert jobs.last("pages") == page.stat().st_mtime
    admin.system(root, root / "catalog", root / "reports")
    jobs.view()
    assert walks.count(("*", "report.json")) == 1                       # one walk for the count and the newest, kept
    loads = []
    monkeypatch.setattr(admin.json, "loads", lambda t, real=json.loads: loads.append(1) or real(t))
    admin.system(root, root / "catalog", root / "reports")
    assert loads.count(1) <= 4                                          # the small files; not captures.json again
    before = len(loads)
    (root / "catalog/captures.json").write_text(json.dumps({"built": "2026-12-28T00:00:00Z", "captures": [{"processed": True}] * 3}))
    s = admin.system(root, root / "catalog", root / "reports")
    assert (s["captures"], s["processed"], s["catalog"]) == (3, 3, "2026-12-28T00:00:00Z") and len(loads) > before
