"""hypso-prod's queue from Management: pause, stop, resume, clear (admins; the worker runs queue.sh) and its state."""
import json
import os
import socket
import stat
import time

import pytest

from portal.common import outbox
from portal.web.accounts import AccountError, Accounts
from portal.web.admin import queue_state
from portal.web.runs import Runs


@pytest.fixture
def made(tmp_path):
    tree, root = tmp_path / "tree", tmp_path / "root"
    tree.mkdir()
    (tree / "queue.sh").write_text('#!/bin/sh\necho "$@" >> "$HYPSO_ROOT/queue.sh.called"\n')
    os.chmod(tree / "queue.sh", stat.S_IRWXU)
    (root / "queue").mkdir(parents=True)
    (root / "queue/20261205T164629_1_hypso2_random.job").write_text("hypso2_random\n0\n\n")
    outbox.beat(root)
    return Runs(tree, root, Accounts(tmp_path / "a.sqlite")), root


def launched(runs, root):
    for path, job in outbox.waiting(root):
        path.unlink()
        assert job["kind"] == "queue"
        runs.queue_launch(job["action"], job.get("job"), bool(job.get("resume")))
    for _ in range(100):
        if (root / "queue.sh.called").is_file():
            return (root / "queue.sh.called").read_text().split("\n")[:-1]
        time.sleep(0.02)
    return None


def test_checked_then_done_by_the_worker(made):
    runs, root = made
    for action, job, says in (("delete", None, "the queue"), ("clear", "none.job", "no such job"), ("clear", "../x.job", "no such job"),
                              ("clear", "a; rm -rf ~.job", "no such job")):
        with pytest.raises(AccountError, match=says):
            runs.queue_control(action, job)
    runs.queue_control("stop", "ignored.job")
    assert launched(runs, root) == ["stop"]
    (root / "queue.sh.called").unlink()
    runs.queue_control("clear", "20261205T164629_1_hypso2_random.job")
    assert launched(runs, root) == ["clear 20261205T164629_1_hypso2_random.job"]
    (root / "queue.sh.called").unlink()
    runs.queue_control("pause-after", "ignored.job")               # stop between captures (hypso-workflow's HYPSO_STOP_FILE)
    assert launched(runs, root) == ["pause-after"]
    (root / "queue.sh.called").unlink()
    (root / "queue/stop-after-capture").touch()
    assert queue_state(root)["queue_stopping"] is True
    runs.queue_launch("rm", None)                                  # the worker checks again
    runs.queue_launch("clear", "x y.job")
    time.sleep(0.2)
    assert not (root / "queue.sh.called").exists()
    (root / "portal/worker.json").unlink()                         # no worker
    with pytest.raises(AccountError, match="worker"):
        runs.queue_control("pause")


def test_runs_and_jobs(tmp_path):
    from portal.web.admin import dataset_run, job_info
    (tmp_path / "d").mkdir()
    s = tmp_path / "d" / "run.status"
    s.write_text("2026-12-01 10:00:00 === d on host1\n2026-12-01 10:00:00 fetch\n2026-12-01 10:01:00   rc=0\n2026-12-01 10:01:00 === finished\n"
                 "2026-12-05 16:46:29 === d on host2\n2026-12-05 16:46:29 fetch\n2026-12-05 19:40:23   rc=1\n2026-12-05 19:40:23 process\n  a detail line\n")
    r = dataset_run(s)
    assert (r["runs"], r["started"], r["host"], r["state"], r["ended"]) == (2, "2026-12-05 16:46:29", "host2", "stopped", "")
    assert [(x["step"], x["rc"]) for x in r["steps"]] == [("fetch", 1), ("process", None)] and dataset_run(s, "d")["state"] == "running"
    s.write_text(s.read_text() + "2026-12-05 20:00:00   rc=0\n2026-12-05 20:00:00 === finished\n")
    assert dataset_run(s)["state"] == "finished with errors"
    j = tmp_path / "0_20261206T101010_5_snr.job"
    j.write_text("snr\n12\npace\n")
    assert {k: job_info(j)[k] for k in ("dataset", "limit", "pace", "priority", "added")} == {"dataset": "snr", "limit": 12, "pace": "pace", "priority": "urgent", "added": "2026-12-06 10:10:10"}


def test_state(tmp_path):
    q = tmp_path / "queue"
    q.mkdir()
    assert queue_state(tmp_path) == {"queue_running": False, "queue_paused": "", "queue_current": "", "queue_stopping": False}
    (q / "paused").write_text("2026-12-06 16:01:11 paused by someone\n")
    (q / ".running").write_text(f"{socket.gethostname()} {os.getpid()}\n")         # this process stands in for the queue
    (q / ".current").write_text("x.job\n")
    assert queue_state(tmp_path) == {"queue_running": True, "queue_paused": "2026-12-06 16:01:11 paused by someone", "queue_current": "x.job", "queue_stopping": False}
    (q / ".running").write_text("otherhost 1\n")
    assert queue_state(tmp_path)["queue_running"] is False


def test_who_holds_the_permission(made, tmp_path):
    import threading

    from portal.web.serve import make_server
    from test_accounts import call
    runs, root = made
    accounts = runs.accounts
    for n, r in (("boss", "admin"), ("ann", "view download order request datasets feature")):
        accounts.join(accounts.invite(n, r), "a long password")
    (tmp_path / "catalog").mkdir()
    (tmp_path / "catalog/captures.json").write_text("{}")
    s = make_server(tmp_path / "catalog", port=0, reports=root / "reports", accounts=tmp_path / "a.sqlite", tree=runs.tree)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    session = {n: accounts.login(n, "a long password") for n in ("boss", "ann")}
    post = lambda n, data: (lambda r: (r[0], json.loads(r[1])))(call(s, "POST", "/api/queue", data, session[n]))  # noqa: E731
    get = lambda n: (lambda r: (r[0], json.loads(r[1])))(call(s, "GET", "/api/queue", None, session[n]))  # noqa: E731
    assert get("ann")[0] == 200 and get("ann")[1]["manage"] is False and get("ann")[1]["log"] == [] and post("ann", {"action": "pause"}) == (400, {"error": "managing the queue needs the permission queue"})
    status, info = get("boss")                                          # admins have every permission
    (job,) = info["jobs"]
    assert status == 200 and info["queue_running"] is False and {k: job[k] for k in ("file", "what", "dataset", "priority", "added", "limit")} == {
        "file": "20261205T164629_1_hypso2_random.job", "what": "hypso2_random", "dataset": "hypso2_random", "priority": "normal", "added": "2026-12-05 16:46:29", "limit": 0}
    assert info["done"] == [] and info["log"] == []
    assert post("boss", {"action": "pause"}) == (200, {"ok": True})
    accounts.set_permissions("ann", accounts.permissions("ann") | {"queue"})
    assert get("ann")[0] == 200 and post("ann", {"action": "resume"}) == (200, {"ok": True})
    assert [j["action"] for _, j in outbox.waiting(root)] == ["pause", "resume"]
    assert sorted(a["action"] for a in accounts.audit() if a["action"].startswith("queue")) == ["queue pause", "queue resume"]
    assert "queue" in accounts.permissions("ann")
    s.shutdown()


def test_move_waiting_jobs_never_the_running_one(made):
    runs, root = made
    q = root / "queue"
    for name in ("20261206T100000_2_a.job", "1_20261206T110000_3_request-4.job", "20261207T090000_4_b.job"):
        (q / name).write_text(name + "\n0\n\n")
    (q / ".current").write_text("1_20261206T110000_3_request-4.job\n")      # running: stays as it is
    names = lambda: sorted(p.name for p in q.glob("*.job"))                    # noqa: E731
    runs.queue_move("20261207T090000_4_b.job", "next")
    assert names()[0] == "1_20261206T110000_3_request-4.job"                  # the running one untouched
    waiting = [n for n in names() if n != "1_20261206T110000_3_request-4.job"]
    assert [n.split("_", 2)[2] for n in waiting] == ["b.job", "hypso2_random.job", "a.job"]
    runs.queue_move(waiting[0], "down")
    waiting = [n for n in names() if n != "1_20261206T110000_3_request-4.job"]
    assert [n.split("_", 2)[2] for n in waiting] == ["hypso2_random.job", "b.job", "a.job"]
    assert not list(q.glob("*.moving")) and len(names()) == 4
    with pytest.raises(AccountError, match="running one"):
        runs.queue_move("1_20261206T110000_3_request-4.job", "down")
    runs.set_priority(4, "urgent")                                            # the running request is not renamed
    assert "1_20261206T110000_3_request-4.job" in names()


def test_forget_done_and_cleared_jobs(made):
    runs, root = made
    done = root / "queue" / "done"
    done.mkdir()
    for n in ("20261201T000000_1_a.job", "20261202T000000_2_b.job"):
        (done / n).write_text("a\n0\n\n")
    assert runs.queue_forget("done", ["20261201T000000_1_a.job"]) == 1
    assert [p.name for p in done.glob("*.job")] == ["20261202T000000_2_b.job"]
    assert runs.queue_forget("done") == 1 and not list(done.glob("*.job"))
    assert len(list((root / "queue/forgotten/done").glob("*.job"))) == 2       # kept, not deleted
    with pytest.raises(AccountError):
        runs.queue_forget("waiting")
    with pytest.raises(AccountError):
        runs.queue_forget("done", ["../x.job"])


def test_remove_the_running_job(made):
    runs, root = made
    job = "20261205T164629_1_hypso2_random.job"
    runs.queue_control("remove", job)
    launched(runs, root)
    for _ in range(100):
        lines = (root / "queue.sh.called").read_text().split("\n")[:-1]
        if len(lines) == 3:
            break
        time.sleep(0.02)
    assert lines == ["stop", f"clear {job}", "resume"]                          # not paused before: goes on after
    (root / "queue.sh.called").unlink()
    (root / "queue/paused").write_text("paused by someone\n")
    runs.queue_control("remove", job)
    launched(runs, root)
    time.sleep(0.3)
    assert (root / "queue.sh.called").read_text().split("\n")[:-1] == ["stop", f"clear {job}"]   # paused before: stays paused
