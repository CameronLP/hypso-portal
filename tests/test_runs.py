import json
import os
import stat
import time

import pytest

from portal.common import outbox
from portal.web import runs as module
from portal.web.accounts import AccountError, Accounts
from portal.web.runs import Runs
from portal.web.usage import Usage

ASK = {"captures": ["venice_2025-03-04T10-38-05Z HYPSO-2", "oslo_2025-03-05T10-38-05Z HYPSO-1"], "methods": ["dps", "machi", "ocsmart"], "reason": "x"}


@pytest.fixture
def made(tmp_path, monkeypatch):
    tree, root = tmp_path / "tree", tmp_path / "root"
    (tree / "profiles").mkdir(parents=True)
    (tree / "profiles/standard.yaml").write_text("")
    for name in ("run_request.sh", "queue.sh"):                    # they only say how they were called
        (tree / name).write_text(f'#!/bin/sh\necho "$@" >> "$HYPSO_ROOT/{name}.called"\n')
        os.chmod(tree / name, stat.S_IRWXU)
    root.mkdir()
    accounts = Accounts(tmp_path / "a.sqlite")
    people = {n: accounts.join(accounts.invite(n, r), "a long password") for n, r in (("boss", "admin"), ("ann", "view download order request datasets feature"), ("pat", "view download order request datasets feature"))}
    accounts.set_approver("pat", ["processing"])
    monkeypatch.setattr(module, "free_gb", lambda: 40)
    outbox.beat(root)                                              # a worker is there
    return Runs(tree, root, accounts), accounts, lambda n: accounts.user(people[n]), root


def called(root, name):
    """What the script was called with, after the worker (here: by hand) has taken the server's jobs."""
    for path, job in outbox.waiting(root):
        path.unlink()
        Runs(root.parent / "tree", root, None).launch(job["id"], job["mode"])
    for _ in range(100):
        if (root / f"{name}.called").is_file():
            return (root / f"{name}.called").read_text().split()
        time.sleep(0.02)
    return None


def step(root, name, **steps):
    folder = root / "library/standard/captures" / name
    folder.mkdir(parents=True, exist_ok=True)
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + 1))      # after the request's start
    (folder / "state.json").write_text(json.dumps({k: {"status": v, "time_utc": now} for k, v in steps.items()}))


def test_who_may_start_and_only_once(made):
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", ASK)
    with pytest.raises(AccountError, match="may not start"):
        accounts.claim_start(who("pat"), r, "queue")
    accounts.decide(who("pat"), r, True, "")
    with pytest.raises(AccountError):
        accounts.claim_start(who("ann"), r, "queue")
    accounts.manage(who("boss"), "starter", {"name": "pat", "on": True})
    accounts.claim_start(who("pat"), r, "queue")
    with pytest.raises(AccountError, match="only approved"):
        accounts.claim_start(who("boss"), r, "now")


def test_queue_follow_cancel(made):
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    assert runs.started_by(r) == ("", "")
    runs.start(request, "queue", "boss")
    assert runs.started_by(r)[0] == "boss" and runs.started_by(r)[1][:2] == "20"
    job, = (root / "queue").glob("*.job")
    assert job.read_text().split() == [f"request-{r}", "0"] and called(root, "queue.sh") == ["run"]
    assert (root / f"requests/{r}/captures.txt").read_text().splitlines() == ["oslo_2025-03-05T10-38-05Z HYPSO-1", "venice_2025-03-04T10-38-05Z HYPSO-2"]
    assert runs.state(r) == "waiting"
    with pytest.raises(AccountError):
        runs.start(request, "queue")
    runs.cancel(r)
    runs.follow()
    assert accounts.request(r)["status"] == "accepted" and not list((root / "queue").glob("*.job"))
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    runs.start(request, "queue")
    lock = open(root / f"requests/{r}/.run.lock", "w")                  # run_request.sh holds it while it runs
    __import__("fcntl").flock(lock, __import__("fcntl").LOCK_EX)
    (root / f"requests/{r}/state").write_text("running\n")
    with pytest.raises(AccountError):
        runs.cancel(r)
    runs.follow()
    assert accounts.request(r)["status"] == "running"
    step(root, "venice_2025-03-04T10-38-05Z", fetch="done", record="done", finished="done")
    step(root, "oslo_2025-03-05T10-38-05Z", fetch="done", l1c="failed")
    (root / f"requests/{r}/state").write_text("failed\n")
    runs.follow()
    assert accounts.request(r)["status"] == "partial" and "1 of 2 captures" in accounts.inbox(who("ann"))[0]["text"]   # some done, some not
    assert "ended partly" in accounts.inbox(who("ann"))[0]["text"]
    assert runs.with_progress(accounts.requests(who("ann")))[0]["progress"] == {"venice_2025-03-04T10-38-05Z": "done", "oslo_2025-03-05T10-38-05Z": "failed"}
    request, before = accounts.claim_start(who("boss"), r, "queue")      # it can be tried again
    assert before == "partial"
    runs.start(request, "queue")
    step(root, "oslo_2025-03-05T10-38-05Z", fetch="done", record="done", finished="done")
    (root / f"requests/{r}/state").write_text("done\n")
    runs.follow()
    assert accounts.request(r)["status"] == "done"


def test_now_has_limits(made, monkeypatch):
    runs, accounts, who, root = made
    r = {"id": 7, "kind": "processing", "data": ASK}
    monkeypatch.setattr(module, "free_gb", lambda: 10)
    with pytest.raises(AccountError, match="memory"):
        runs.start(r, "now")
    monkeypatch.setattr(module, "free_gb", lambda: 40)
    for bad in ({**r, "kind": "target"}, {**r, "data": {**ASK, "captures": ["x; rm -rf / HYPSO-2"]}}, {**r, "data": {**ASK, "captures": ["a_1 HYPSO-2"] * 11}}):
        with pytest.raises(AccountError):
            runs.start(bad, "now")
    assert not (root / "requests/7/state").exists()
    runs.start(r, "now")
    assert called(root, "run_request.sh") == ["7"] and runs.state(7) == "running"
    with pytest.raises(AccountError, match="another request"):
        runs.start({**r, "id": 8}, "now")
    with pytest.raises(AccountError):
        runs.start({**r, "id": 9}, "shell")


def test_a_run_that_died_is_noticed(made):
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "now")
    runs.start(request, "now")
    runs.follow()
    assert accounts.request(r)["status"] == "running"               # just started
    old = time.time() - 600
    os.utime(root / f"requests/{r}/state", (old, old))
    runs.follow()
    assert accounts.request(r)["status"] == "failed"


def test_one_ac_method_failed_is_partial(made):
    """A capture processed with one AC method failed and another made: the request ends partial, with the failure
    explained, not failed (the user, 2026-12-19)."""
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    runs.start(request, "queue")
    step(root, "venice_2025-03-04T10-38-05Z", fetch="done", record="done", finished="done")
    step(root, "oslo_2025-03-05T10-38-05Z", fetch="done", l1c="done", **{"l2a.ocsmart": "done", "l2a.toybox": "failed"}, finished="done")
    (root / f"requests/{r}/state").write_text("done\n")
    runs.follow()
    assert accounts.request(r)["status"] == "partial"
    assert "2 of 2 captures processed, 1 of them without every AC method" in accounts.inbox(who("ann"))[0]["text"]
    progress = runs.with_progress(accounts.requests(who("ann")))[0]
    assert progress["progress"]["oslo_2025-03-05T10-38-05Z"] == "partial" and "oslo_2025-03-05T10-38-05Z" in progress["failures"]
    steps = runs.steps(r)["oslo_2025-03-05T10-38-05Z"]                  # the run log view shows them per capture
    assert {x["step"]: x["status"] for x in steps}["l2a.toybox"] == "failed" and {x["step"] for x in steps} >= {"fetch", "l1c", "finished"}


def test_counted_at_start_given_back_when_not_processed(made):
    runs, accounts, who, root = made
    usage = Usage(accounts)
    runs.usage = usage
    (runs.tree / "profiles/standard.yaml").write_text("methods: [dps, machi, ocsmart]\n")
    r = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    assert runs.units(request) == (6, 2)
    usage.charge_process("ann", 6, 2, f"request {r}", "boss")             # as the server does, with the start
    runs.start(request, "queue")
    runs.cancel(r)
    runs.follow()
    assert usage.used("ann", 0)["units"] == 0       # taken out of the queue: all back
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    usage.charge_process("ann", *runs.units(request), f"request {r}", "boss")
    runs.start(request, "queue")
    step(root, "venice_2025-03-04T10-38-05Z", fetch="done", record="done", finished="done")
    step(root, "oslo_2025-03-05T10-38-05Z", fetch="done", l1c="failed")
    (root / f"requests/{r}/state").write_text("failed\n")
    runs.follow()
    assert usage.used("ann", 0)["units"] == 3                                   # the failed capture given back
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    assert runs.units(request) == (3, 1)                                        # tried again: venice is done, not charged again


def test_process_directly_within_the_allocation_else_a_request(made, tmp_path):
    import threading

    from portal.web.serve import make_server
    from test_accounts import call
    runs, accounts, who, root = made
    (runs.tree / "profiles/standard.yaml").write_text("methods: [dps, machi, ocsmart]\n")
    (tmp_path / "catalog").mkdir()
    (tmp_path / "catalog/captures.json").write_text("{}")
    s = make_server(tmp_path / "catalog", port=0, reports=root / "reports", accounts=tmp_path / "a.sqlite", tree=runs.tree)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    session = {n: accounts.login(n, "a long password") for n in ("ann", "pat", "boss")}
    post = lambda n, action, data: (lambda r: (r[0], json.loads(r[1])))(call(s, "POST", "/api/" + action, data, session[n]))  # noqa: E731
    want = {"captures": ASK["captures"], "methods": ["dps", "machi", "ocsmart"], "mask": True}
    assert post("ann", "process", {"data": want}) == (400, {"error": "your account cannot process directly: send a request"})
    accounts.set_permissions("ann", accounts.permissions("ann") | {"process"})
    assert "process_now" in post("ann", "process", {"data": want, "mode": "now"})[1]["error"]       # at once: its own permission
    status, out = post("ann", "process", {"data": want, "mode": "queue"})
    assert status == 200 and out["started"] == "queue", out
    r = accounts.request(out["id"])
    assert (r["status"], r["direct"], r["decided_by"], r["data"]["reason"]) == ("queued", 1, "ann", "processed directly") and called(root, "queue.sh") == ["run"]
    assert Usage(accounts).used("ann", 0)["units"] == 6 and any(a["action"] == "process directly" for a in accounts.audit())
    assert post("ann", "requests/cancel", {"id": r["id"]})[0] == 200                     # their own: they can take it out again
    assert accounts.request(r["id"])["status"] == "accepted" and post("ann", "requests/start", {"id": r["id"], "mode": "queue"})[0] == 200
    Usage(accounts).set_settings({"quota_process_units": 8})                             # 6 used: the next 6 are over
    status, out = post("ann", "process", {"data": want})
    assert status == 400 and "over the processing quota" in out["error"] and "say what it is for" in out["error"]
    status, out = post("ann", "process", {"data": {**want, "reason": "a time series"}})
    assert status == 200 and out["request"] and accounts.request(out["id"])["status"] == "new" and "over the processing quota" in accounts.request(out["id"])["note"]
    assert any("over the processing quota" in m["text"] for m in accounts.inbox(who("pat")))     # who approves is told why
    accounts.decide(who("pat"), out["id"], True, "")
    accounts.manage(who("boss"), "starter", {"name": "pat", "on": True})
    status, err = post("pat", "requests/start", {"id": out["id"], "mode": "queue"})
    assert status == 400 and err["over"] is True and accounts.request(out["id"])["status"] == "accepted"
    assert post("pat", "requests/start", {"id": out["id"], "mode": "queue", "over": True})[0] == 200       # asked, and started anyway
    assert Usage(accounts).used("ann", 0)["units"] == 12 and accounts.request(out["id"])["status"] == "queued"
    assert post("boss", "admin/default_setup", {"name": "standard"}) == (200, {"default_setup": "standard"}) and accounts.default_setup() == "standard"
    assert post("boss", "admin/default_setup", {"name": "nothing"})[0] == 400 and post("ann", "admin/default_setup", {"name": "standard"})[0] == 403
    s.shutdown()


def test_nothing_starts_without_the_worker(made):
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    (root / "portal/worker.json").unlink()
    with pytest.raises(AccountError, match="worker is not running"):
        runs.start(request, "queue")
    assert runs.state(r) == "" and not list((root / "queue").glob("*.job")) if (root / "queue").exists() else True


def test_the_server_only_writes_a_job(made):
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "now")
    runs.start(request, "now")
    assert not (root / "run_request.sh.called").exists()                     # nothing started by the server
    assert [j for _, j in outbox.waiting(root)][0]["kind"] == "request" and called(root, "run_request.sh") == [str(r)]


def test_told_when_taken_out_or_cleared(made):
    runs, accounts, who, root = made
    usage = Usage(accounts)
    runs.usage = usage
    inbox = lambda: [m["text"] for m in accounts.inbox(who("ann"))]  # noqa: E731
    numbers = []
    for _ in range(2):
        r = accounts.add_request(who("ann"), "processing", ASK)
        accounts.decide(who("pat"), r, True, "")
        request, _ = accounts.claim_start(who("boss"), r, "queue")
        usage.charge_process("ann", *runs.units(request), f"request {r}", "boss")
        runs.start(request, "queue")
        numbers.append(r)
    first, second = numbers
    assert sorted(runs.in_queue()) == sorted(numbers)
    runs.cancel(first, "boss")
    runs.follow()
    assert any(f"Your request {first}" in t and "taken out of the queue by boss" in t for t in inbox())
    for job in (root / "queue").glob(f"*_request-{second}.job"):     # queue.sh clear
        job.unlink()
    assert not runs.cleared(second)                                 # not yet: it may just be being queued
    old = time.time() - 120
    os.utime(root / f"requests/{second}/state", (old, old))
    assert runs.cleared(second)
    runs.follow()
    assert accounts.request(second)["status"] == "accepted" and runs.state(second) == "cancelled"
    assert any(f"Your request {second}" in t and "cleared from the processing queue" in t for t in inbox())
    assert usage.used("ann", 0)["units"] == 0                       # both given back


def test_told_about_the_queue(made):
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    runs.start(request, "queue")
    accounts.run_status(r, "queued", "")
    assert runs.in_queue() == [r]
    (runs.folder(r) / "mode").write_text("now")                     # run beside the queue: not concerned
    assert runs.in_queue() == []
    (runs.folder(r) / "mode").write_text("queue")
    accounts.tell_requests(runs.in_queue(), "The processing queue was paused by boss.")
    assert any(m["text"].startswith("The processing queue was paused by boss. Your request") and f"request {r} " in m["text"] for m in accounts.inbox(who("ann")))
    accounts.tell_requests([], "nothing")                            # none: no error


def test_the_default_setup_for_who_may_not_choose(tmp_path):
    from types import SimpleNamespace

    from portal.web.serve import Handler
    accounts = Accounts(tmp_path / "a.sqlite")
    setup = SimpleNamespace(available=lambda: False, profile_text=lambda name: name,
                            check=lambda text: {"ok": True, "settings": {"methods": [{"method": "polymer" if text == "paper" else "dps", "masked": True}]}})
    me = SimpleNamespace(runs=SimpleNamespace(setup=setup), accounts=accounts)
    ask = {"captures": ASK["captures"], "methods": ["dps"], "setup": "methods: [polymer]", "reason": "x"}
    assert Handler.with_setup(me, {"permissions": ["request"]}, dict(ask)).get("setup") is None          # standard (no profile)
    accounts.set_default_setup("paper")
    out = Handler.with_setup(me, {"permissions": ["request"]}, {**ask, "setup": None, "profile": "full"})
    assert out["profile"] == "paper" and out["methods"] == ["polymer"] and "setup" not in out
    before = {"data": {"profile": "full"}}                                       # someone else's request, changed: its setup stays
    assert Handler.with_setup(me, {"permissions": ["approve_processing"]}, {**ask, "setup": None, "profile": "x"}, before)["profile"] == "full"
    assert Handler.with_setup(me, {"permissions": ["request", "choose_setup"]}, {**ask, "setup": None, "profile": "x"})["profile"] == "x"   # chosen


def test_analysis_pages_after_a_request_that_asked(made, monkeypatch):
    import portal.worker as worker_module
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", {**ASK, "pages": True})
    plain = accounts.add_request(who("ann"), "processing", ASK)
    assert accounts.request(r)["data"]["pages"] is True and "pages" not in accounts.request(plain)["data"]
    for n in (r, plain):
        accounts.decide(who("pat"), n, True, "")
        request, _ = accounts.claim_start(who("boss"), n, "queue")
        runs.start(request, "queue")
    step(root, "venice_2025-03-04T10-38-05Z", fetch="done", record="done", finished="done")
    step(root, "oslo_2025-03-05T10-38-05Z", fetch="done", l1c="failed")
    assert runs.pages_due() == []                                                # not ended yet
    for n in (r, plain):
        (root / f"requests/{n}/state").write_text("failed\n")
    runs.follow()
    due = runs.pages_due()
    assert [(x["id"], c) for x, c in due] == [(r, ["venice_2025-03-04T10-38-05Z"])]  # only what was processed, only who asked
    # the worker makes them (here a stand-in for portal.reports), once, and tells the person
    w = worker_module.Worker.__new__(worker_module.Worker)
    w.runs, w.people, w.catalog, w.reports = runs, accounts, root / "catalog", root / "reports"
    w.jobs = type("J", (), {"python": "true"})()
    monkeypatch.setattr(worker_module, "reports_running", lambda: False)
    monkeypatch.setattr(worker_module, "free_gb", lambda: 10)
    w.request_pages()
    assert not (root / f"requests/{r}/pages").exists()                          # not enough memory: later
    monkeypatch.setattr(worker_module, "free_gb", lambda: 100)
    monkeypatch.setattr(worker_module.subprocess, "run", lambda cmd, **k: type("R", (), {"returncode": 0})())
    w.request_pages()
    for _ in range(100):
        if (root / f"requests/{r}/pages").read_text().startswith("done"):
            break
        time.sleep(0.02)
    assert (root / f"requests/{r}/pages").read_text().startswith("done") and runs.pages_due() == []
    assert any(m["text"].startswith(f"The analysis pages of your request {r}") for m in accounts.inbox(who("ann")))


def test_paused_between_captures_is_queued_again(made):
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    runs.start(request, "queue")
    accounts.run_status(r, "running", "")
    (root / f"requests/{r}/state").write_text("waiting\n")                    # run_request.sh after queue.sh pause-after
    runs.follow()
    assert accounts.request(r)["status"] == "queued"
    assert any("paused between captures" in m["text"] for m in accounts.inbox(who("ann")))


def test_none_processed_is_failed_not_partial(made):
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    runs.start(request, "queue")
    step(root, "venice_2025-03-04T10-38-05Z", fetch="done", l1c="failed")
    step(root, "oslo_2025-03-05T10-38-05Z", fetch="done", l1c="failed")
    (root / f"requests/{r}/state").write_text("failed\n")
    runs.follow()
    assert accounts.request(r)["status"] == "failed"
    assert "partial" in accounts.FINISHED and "partial" in __import__("portal.web.accounts", fromlist=["STATUSES"]).STATUSES


def test_done_only_when_finished_in_this_run(made):
    """A capture is done when its processing is over (the step "finished") in this request's run: not after the fetch
    and its L1A record, not with a record written after a product, not finished in an earlier run."""
    runs, root = made[0], made[3]
    folder = root / "library/standard/captures" / "venice_2025-03-04T10-38-05Z"
    folder.mkdir(parents=True, exist_ok=True)
    def state(**steps):
        (folder / "state.json").write_text(json.dumps({k: {"status": s, "time_utc": t} for k, (s, t) in steps.items()}))
        return runs.status(folder.name, "2026-12-09T08:00:00Z")
    old, t1, t2, t3 = "2026-11-01T00:00:00Z", "2026-12-09T08:10:00Z", "2026-12-09T08:20:00Z", "2026-12-09T08:30:00Z"
    assert state(fetch=("done", t1), record=("done", t1)) == "waiting"
    assert state(fetch=("done", t1), record=("done", t3), l1c=("done", t2)) == "done"                       # older state.json
    late = "2026-12-11T23:11:32Z"                                                                           # a record after a product
    assert state(fetch=("done", late), l1a=("done", late), l1c=("done", late), record=("done", late)) == "started"
    assert state(fetch=("done", t1), record=("done", t3), l1c=("done", t2), finished=("done", old)) == "started"
    assert state(fetch=("done", t1), record=("done", t3), l1c=("done", t2), finished=("done", t3)) == "done"
    assert state(l1c=("done", t1), **{"l2a.ocsmart": ("failed", old)}, finished=("done", t2)) == "done"   # an old failure
    assert state(l1c=("done", t1), **{"l2a.ocsmart": ("failed", t2)}) == "failed"
    # one AC method failed, another made its products, processing over: partial, not failed (the user, 2026-12-19)
    assert state(l1c=("done", t1), **{"l2a.ocsmart": ("done", t2), "l2a.toybox": ("failed", t2)}, finished=("done", t3)) == "partial"
    assert state(l1c=("done", t1), **{"l2a.toybox": ("failed", t2)}, finished=("done", t3)) == "failed"            # no AC made
    assert state(l1c=("failed", t1), **{"l2a.ocsmart": ("done", t2)}, finished=("done", t3)) == "failed"           # not an AC step
    assert state(l1c=("done", t1), **{"l2a.ocsmart": ("done", t2), "l2a.toybox": ("failed", t2)}) == "failed"       # still running
    assert state(l1c=("done", old), finished=("done", old)) == "waiting"
    assert runs.status(folder.name) == "done"                                                               # ever done


def test_captures_tried_before_need_reprocess(made, tmp_path):
    """Processed or failed captures: not processed again without a person deciding, unless reprocess (or queue)."""
    import threading

    from portal.web.serve import make_server
    from test_accounts import call
    runs, accounts, who, root = made
    (runs.tree / "profiles/standard.yaml").write_text("methods: [dps, machi, ocsmart]\n")
    (tmp_path / "catalog").mkdir()
    (tmp_path / "catalog/captures.json").write_text("{}")
    s = make_server(tmp_path / "catalog", port=0, reports=root / "reports", accounts=tmp_path / "a.sqlite", tree=runs.tree)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    session = {n: accounts.login(n, "a long password") for n in ("ann", "pat", "boss")}
    post = lambda n, action, data: (lambda r: (r[0], json.loads(r[1])))(call(s, "POST", "/api/" + action, data, session[n]))  # noqa: E731
    accounts.set_permissions("ann", accounts.permissions("ann") | {"process"})
    want = {"captures": ASK["captures"], "methods": ["dps", "machi", "ocsmart"], "mask": True}
    status, out = post("ann", "process", {"data": want, "mode": "queue"})                 # nothing tried yet: processed directly
    assert status == 200 and out["started"] == "queue", out
    first = out["id"]
    step(root, "venice_2025-03-04T10-38-05Z", l1a="done", l1c="failed")                  # it failed
    status, out = post("ann", "process", {"data": want, "mode": "queue"})
    assert status == 400 and "permission reprocess" in out["error"] and "1 failed" in out["error"], out
    assert post("ann", "requests/cancel", {"id": first})[0] == 200
    status, out = post("ann", "requests/start", {"id": first, "mode": "queue"})          # their own failed request, again
    assert status == 400 and "permission reprocess" in out["error"], out
    step(root, "venice_2025-03-04T10-38-05Z", l1a="done", l1c="done")                    # processed: the same
    assert "processed here before" in post("ann", "process", {"data": want, "mode": "queue"})[1]["error"]
    assert post("ann", "requests", {"kind": "processing", "data": {**want, "reason": "again"}})[0] == 200     # a person decides
    accounts.set_permissions("ann", accounts.permissions("ann") | {"reprocess"})
    status, out = post("ann", "requests/start", {"id": first, "mode": "queue"})
    assert status == 200, out
    s.shutdown()


def test_stopped_in_the_queue_is_queued_again_then_can_be_taken_out(made):
    """queue.sh stop kills the running job and keeps it in the queue: no run holds the lock, the state still says running."""
    import fcntl
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    runs.start(request, "queue")
    folder = root / f"requests/{r}"
    with open(folder / ".run.lock", "w") as lock:                                  # run_request.sh runs
        fcntl.flock(lock, fcntl.LOCK_EX)
        (folder / "state").write_text("running\n")
        assert runs.locked(r)
        runs.follow()
        assert accounts.request(r)["status"] == "running"
    assert not runs.locked(r)                                                      # killed by queue.sh stop
    runs.follow()
    assert (folder / "state").read_text().strip() == "stopped"
    assert accounts.request(r)["status"] == "queued"
    assert any("stopped: it goes on" in m["text"] for m in accounts.inbox(who("ann")))
    (folder / "state").write_text("running\n")                                     # resumed: run_request.sh again
    with open(folder / ".run.lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        runs.follow()
        assert accounts.request(r)["status"] == "running"
    runs.follow()
    with pytest.raises(AccountError, match="in the queue or running"):
        runs.start(request, "queue")
    runs.cancel(r, "boss")                                                         # stopped: may be taken out
    assert not list((root / "queue").glob(f"*_request-{r}.job"))
    runs.follow()
    assert accounts.request(r)["status"] == "accepted"


def test_stopped_then_cleared_by_queue_sh_is_cancelled(made):
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    runs.start(request, "queue")
    accounts.run_status(r, "running", "")
    (root / f"requests/{r}/state").write_text("stopped\n")
    for job in (root / "queue").glob(f"*_request-{r}.job"):                       # queue.sh clear
        job.unlink()
    old = time.time() - 120
    os.utime(root / f"requests/{r}/state", (old, old))
    runs.follow()
    assert accounts.request(r)["status"] == "accepted"


def test_up_to_l1c(made):
    """Process up to L1C: in the request, in its workflow.yaml (processing.up_to), one unit a capture."""
    from portal.web.accounts import check_request
    runs, accounts, who, root = made
    assert check_request("processing", {**ASK, "up_to": "L1C"})["up_to"] == "L1C"
    assert "up_to" not in check_request("processing", {**ASK, "up_to": "L2"})
    with pytest.raises(AccountError, match="up to"):
        check_request("processing", {**ASK, "up_to": "L2B"})
    r = accounts.add_request(who("ann"), "processing", {**ASK, "up_to": "L1C"})
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    assert runs.units(request) == (2, 2)
    runs.start(request, "queue")
    assert "  up_to: L1C\n" in (root / f"requests/{r}/workflow.yaml").read_text()
    r2 = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r2, True, "")
    request2, _ = accounts.claim_start(who("boss"), r2, "queue")
    runs.start(request2, "queue")
    assert "  up_to:" not in (root / f"requests/{r2}/workflow.yaml").read_text()


def test_georeferencing(made):
    """The request's georeferencing: checked, kept as chosen (auto too: the library default may change), in its workflow.yaml (processing.georeferencing)."""
    from portal.web.accounts import check_request
    runs, accounts, who, root = made
    assert check_request("processing", {**ASK, "georeferencing": "direct"})["georeferencing"] == "direct"
    assert check_request("processing", {**ASK, "georeferencing": "auto"})["georeferencing"] == "auto"
    assert "georeferencing" not in check_request("processing", ASK)                               # none: the library's default
    with pytest.raises(AccountError, match="georeferencing"):
        check_request("processing", {**ASK, "georeferencing": "gcp"})
    r = accounts.add_request(who("ann"), "processing", {**ASK, "up_to": "L1C", "georeferencing": "indirect"})
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    runs.start(request, "queue")
    assert "  up_to: L1C\n  georeferencing: indirect\n" in (root / f"requests/{r}/workflow.yaml").read_text()


def test_auto_is_written_as_chosen():
    """An explicit auto goes into workflow.yaml, so a later change of hypso-workflow's default never changes it."""
    from portal.web.runs import run_settings
    assert run_settings({"georeferencing": "auto"}) == "  georeferencing: auto\n" and run_settings({}) == ""


def test_both_is_written_and_charged_twice(made):
    from portal.web.accounts import check_request
    from portal.web.runs import run_settings
    assert run_settings({"georeferencing": "both"}) == "  georeferencing: both\n"
    runs = made[0]
    data = {"captures": ["venice_2025-03-04T10-38-05Z HYPSO-2"], "methods": ["dps"], "up_to": "L1C"}
    assert runs.units({"data": {**data, "georeferencing": "both"}})[0] == 2 * runs.units({"data": data})[0]
    assert check_request("processing", {"captures": ["venice_1 HYPSO-2"], "methods": ["dps"], "reason": "r", "georeferencing": "both"})["georeferencing"] == "both"
