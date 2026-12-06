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
        runs.queue_launch(job["action"], job.get("job"))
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
    runs.queue_launch("rm", None)                                  # the worker checks again
    runs.queue_launch("clear", "x y.job")
    time.sleep(0.2)
    assert not (root / "queue.sh.called").exists()
    (root / "portal/worker.json").unlink()                         # no worker
    with pytest.raises(AccountError, match="worker"):
        runs.queue_control("pause")


def test_state(tmp_path):
    q = tmp_path / "queue"
    q.mkdir()
    assert queue_state(tmp_path) == {"queue_running": False, "queue_paused": "", "queue_current": ""}
    (q / "paused").write_text("2026-12-06 16:01:11 paused by someone\n")
    (q / ".running").write_text(f"{socket.gethostname()} {os.getpid()}\n")         # this process stands in for the queue
    (q / ".current").write_text("x.job\n")
    assert queue_state(tmp_path) == {"queue_running": True, "queue_paused": "2026-12-06 16:01:11 paused by someone", "queue_current": "x.job"}
    (q / ".running").write_text("otherhost 1\n")
    assert queue_state(tmp_path)["queue_running"] is False


def test_who_holds_the_permission(made, tmp_path):
    import threading

    from portal.web.serve import make_server
    from test_accounts import call
    runs, root = made
    accounts = runs.accounts
    for n, r in (("boss", "admin"), ("ann", "member")):
        accounts.join(accounts.invite(n, r), "a long password")
    (tmp_path / "catalog").mkdir()
    (tmp_path / "catalog/captures.json").write_text("{}")
    s = make_server(tmp_path / "catalog", port=0, reports=root / "reports", accounts=tmp_path / "a.sqlite", tree=runs.tree)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    session = {n: accounts.login(n, "a long password") for n in ("boss", "ann")}
    post = lambda n, data: (lambda r: (r[0], json.loads(r[1])))(call(s, "POST", "/api/queue", data, session[n]))  # noqa: E731
    get = lambda n: (lambda r: (r[0], json.loads(r[1])))(call(s, "GET", "/api/queue", None, session[n]))  # noqa: E731
    assert get("ann")[0] == 403 and post("ann", {"action": "pause"}) == (400, {"error": "managing the queue needs the permission queue"})
    status, info = get("boss")                                          # admins have every permission
    assert status == 200 and info["jobs"] == [{"file": "20261205T164629_1_hypso2_random.job", "what": "hypso2_random"}] and info["queue_running"] is False
    assert post("boss", {"action": "pause"}) == (200, {"ok": True})
    accounts.set_permissions("ann", accounts.permissions("ann") | {"queue"})
    assert get("ann")[0] == 200 and post("ann", {"action": "resume"}) == (200, {"ok": True})
    assert [j["action"] for _, j in outbox.waiting(root)] == ["pause", "resume"]
    assert sorted(a["action"] for a in accounts.audit() if a["action"].startswith("queue")) == ["queue pause", "queue resume"]
    assert "queue" in accounts.permissions("ann")
    s.shutdown()
