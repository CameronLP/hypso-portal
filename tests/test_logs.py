import json
import os

import pytest

from portal.web import logs
from portal.web.accounts import AccountError, Accounts


def test_steps_jobs_and_deletion(tmp_path):
    for name, state in (("a_1", {"l1c": {"status": "done", "seconds": 80, "time_utc": "2026-12-01T10:00:00Z", "valid_pixels": 5}, "l2a.dps": {"status": "failed", "error": "no luck", "time_utc": "2026-12-01T11:00:00Z"}}), ("b_2", "broken")):
        d = tmp_path / "library/standard/captures" / name
        d.mkdir(parents=True)
        (d / "state.json").write_text(json.dumps(state))
    rows = logs.steps(tmp_path)
    assert [(r["capture"], r["step"], r["status"], r["note"]) for r in rows] == [("a_1", "l2a.dps", "failed", "no luck"), ("a_1", "l1c", "done", "5 valid pixels")] and rows[1]["profile"] == "standard"
    s = logs.summary(tmp_path)                                          # the overview's: counts per step, the latest failures
    assert s["steps"]["l1c"] == {"done": 1, "failed": 0, "skipped": 0, "other": 0, "last": "2026-12-01 10:00:00"} and s["steps"]["l2a.dps"]["failed"] == 1
    assert [r["capture"] for r in s["failures"]] == ["a_1"]
    (tmp_path / "datasets/x").mkdir(parents=True)
    (tmp_path / "datasets/x/run.status").write_text("2026-12-01 15:04:11 === x on y\n2026-12-01 15:04:12 update 200\n2026-12-01 15:05:12   rc=0\n2026-12-01 15:05:12 pace\n2026-12-01 15:05:15   rc=1\n2026-12-01 15:06:00 tables\n")
    month = tmp_path / "logs/2026-12"
    month.mkdir(parents=True)
    good, bad, other = month / "20261201T150412_discover-update_x_867881.log", month / "20261130T150412_tables_x_2.log", month / "notes.txt"
    good.write_text("INFO fine\n")
    bad.write_text("2026 hypso ERROR: no\nTraceback (most recent call last):\n")
    other.write_text("keep")
    (tmp_path / "logs/2026-12/20261129T000000_evil_1.log").symlink_to(other)
    j = {(r["job"], r["dataset"]): r for r in logs.jobs(tmp_path, tmp_path / "proc")}
    assert j["update 200", "x"]["seconds"] == 60 and j["pace", "x"]["state"] == "rc=1" and j["tables", "x"]["errors"] in (None, 2)
    assert j["discover-update", "x"]["state"] == "ended" and ("evil", "") not in j
    assert next(r for r in logs.jobs(tmp_path, tmp_path / "proc") if r["file"].endswith("_2.log"))["state"] == "errors in the log"
    (tmp_path / "proc/867881").mkdir(parents=True)
    (tmp_path / "proc/867881/cmdline").write_bytes(b"python\0hypso-workflow")
    assert next(r for r in logs.jobs(tmp_path, tmp_path / "proc") if r["file"].endswith("_867881.log"))["state"] == "running"
    assert logs.read(tmp_path, "2026-12", good.name) == "INFO fine\n"
    for folder, name in (("..", good.name), ("2026-12", "../../x.log"), ("2026-12", "notes.txt"), ("2026-12", "20261129T000000_evil_1.log"), ("2026-12", "20261201T000000_gone_1.log")):
        assert logs.read(tmp_path, folder, name) is None
    os.utime(bad, (1e9, 1e9))
    os.utime(other, (1e9, 1e9))
    assert logs.purge(tmp_path, 0) == 0 and bad.exists()
    assert logs.purge(tmp_path, 30) == 1 and not bad.exists() and good.exists() and other.exists()


def test_actions_are_recorded_and_deleted(tmp_path):
    now = [1e6]
    a = Accounts(tmp_path / "a.sqlite", clock=lambda: now[0])
    boss, ann = (a.user(a.join(a.invite(n, r), "a long password")) for n, r in (("boss", "admin"), ("ann", "view download order request datasets feature")))
    a.act("ann", "sign in")
    a.note("boss", "run", "index")
    assert [(r["admin"], r["kind"]) for r in a.audit()] == [("boss", "admin"), ("ann", "user")]
    now[0] += 181 * 86400
    a.act("ann", "order saved")
    assert [r["action"] for r in a.audit()] == ["order saved", "run"]                          # what admins did is kept
    a.manage(boss, "options", {"log_admin_days": 100})
    assert "run" not in [r["action"] for r in a.audit()]
    a.manage(boss, "options", {"log_users": 0})
    a.act("ann", "unseen")
    assert "unseen" not in [r["action"] for r in a.audit()]
    a.remove("ann")
    assert all(r["kind"] == "admin" for r in a.audit())
    for bad in ({}, {"log_user_days": -1}, {"log_user_days": "5"}, {"scripts": 2}, {"nothing": 1}):
        with pytest.raises(AccountError):
            a.manage(boss, "options", bad)


def test_download_keys(tmp_path):
    now = [1e6]
    a = Accounts(tmp_path / "k.sqlite", clock=lambda: now[0])
    boss, ann, vic = (a.user(a.join(a.invite(n, r), "a long password")) for n, r in (("boss", "admin"), ("ann", "view download order request datasets feature"), ("vic", "view")))
    key = a.download_key(ann, ["c_1", "c_2"])
    assert a.key_opens(key, "c_1") and not a.key_opens(key, "c_3") and not a.key_opens("x", "c_1") and not a.key_opens(None, "c_1")
    assert key not in (tmp_path / "k.sqlite").read_bytes().decode("latin1")
    with pytest.raises(AccountError, match="cannot download"):
        a.download_key(vic, ["c_1"])
    a.manage(boss, "options", {"scripts": 0})
    assert not a.key_opens(key, "c_1")
    for act in (lambda: a.download_key(ann, ["c_1"]), lambda: a.place_order(ann, ["c_1"], ["L1C"])):
        with pytest.raises(AccountError, match="switched off"):
            act()
    a.manage(boss, "options", {"scripts": 1})
    a.set_permissions("ann", "view".split())
    assert not a.key_opens(key, "c_1")
    a.set_permissions("ann", "view download order request datasets feature".split())
    a.change("ann", enabled=0)
    assert not a.key_opens(key, "c_1")
    a.change("ann", enabled=1)
    assert a.key_opens(key, "c_1")
    now[0] += 8 * 86400
    assert not a.key_opens(key, "c_1")


def test_states_kept_over_a_restart(tmp_path, monkeypatch):
    """TODO 149: the states read are kept in a file; a new server reads only the changed ones again."""
    folder = tmp_path / "library/captures/2026/2026_12/a_2026-12-01T00-00-00Z"
    folder.mkdir(parents=True)
    (folder / "state.json").write_text(json.dumps({"l1a": {"status": "done", "time_utc": "2026-12-01T01:00:00Z"}}))
    monkeypatch.setattr(logs, "_seen", {})
    first = logs.steps(tmp_path)
    assert (tmp_path / logs.STORE).is_file()
    monkeypatch.setattr(logs, "_seen", {})                       # a restart
    read = []
    monkeypatch.setattr(logs, "_read_state", lambda p: read.append(p) or ({}, {}))
    assert logs.steps(tmp_path) == first and not read
    (folder / "state.json").write_text("{}")
    os.utime(folder / "state.json", ns=(1, 1))
    logs.steps(tmp_path)
    assert read == [folder / "state.json"]
