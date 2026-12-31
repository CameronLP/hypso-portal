"""Processing setup (portal.web.setup): a request's profile, its priority in the queue, and the server's setup actions.

hypso-workflow is stood in for by a fake ``.venv/bin/python`` in the tree (it answers the schema commands); one test runs
the real one where it is installed."""
import json
import os
import stat
import threading

import pytest
import yaml

from portal.common import outbox
from portal.web import runs as runs_module
from portal.web.accounts import AccountError, Accounts
from portal.web.runs import Runs
from portal.web.setup import Setup, check_priority

VENICE, OSLO = "venice_2025-03-04T10-38-05Z HYPSO-2", "oslo_2025-03-05T10-38-05Z HYPSO-1"
STANDARD = "coeff_type: abs\nrelease: V3.1\nmethods:\n  - { method: machi }\n  - { method: dps }\n  - { method: ocsmart }\n"
FAKE = """#!/bin/sh
# python -m hypso_workflow.schema COMMAND ...: canned answers; venice is processed with any setup, oslo is not
input=$(cat)
case "$3" in
  options) echo '{"methods": [{"name": "machi"}], "profiles": []}';;
  check) case "$input" in *nope*) echo '{"ok": false, "error": "unknown AC method nope"}';;
         *) echo '{"ok": true, "error": "", "settings": {"methods": [{"method": "polymer", "masked": false}]}, "files": {}}';; esac;;
  done) echo '{"ok": true, "todo": {"venice_2025-03-04T10-38-05Z": [], "oslo_2025-03-05T10-38-05Z": ["l2a.polymer"]}}';;
esac
"""


@pytest.fixture
def tree(tmp_path):
    tree = tmp_path / "tree"
    (tree / "profiles").mkdir(parents=True)
    (tree / "profiles/standard.yaml").write_text("# The usual.\n" + STANDARD)
    (tree / "profiles/full.yaml").write_text("methods: [machi, polymer]\n")
    (tree / ".venv/bin").mkdir(parents=True)
    (tree / ".venv/bin/python").write_text(FAKE)
    os.chmod(tree / ".venv/bin/python", stat.S_IRWXU)
    for name in ("run_request.sh", "queue.sh"):
        (tree / name).write_text("#!/bin/sh\n")
        os.chmod(tree / name, stat.S_IRWXU)
    return tree


def test_the_profile_of_a_request(tree, tmp_path):
    s = Setup(tree, tmp_path / "root")
    assert s.profile_of({"methods": ["dps", "machi", "ocsmart"], "mask": True}) == ("standard", (tree / "profiles/standard.yaml").read_text())
    name, text = s.profile_of({"methods": ["dps"], "mask": False})
    assert name == "" and yaml.safe_load(text) == {"coeff_type": "abs", "release": "V3.1", "methods": [{"method": "dps", "masked": False}]}
    assert s.profile_of({"profile": "full"}) == ("full", "methods: [machi, polymer]\n")
    assert s.profile_of({"setup": "methods: [acolite]\n", "methods": ["dps"]}) == ("", "methods: [acolite]\n")
    for bad in ("../x", "none"):
        with pytest.raises(AccountError):
            s.profile_of({"profile": bad})
    assert s.methods_of(STANDARD) == 3 and s.methods_of("- a") == 1


def test_options_check_and_todo_through_the_workflow(tree, tmp_path):
    s = Setup(tree, tmp_path / "root")
    assert s.options()["methods"] == [{"name": "machi"}]
    assert s.check("methods: [nope]") == {"ok": False, "error": "unknown AC method nope"}
    assert s.todo("methods: [polymer]", ["venice_2025-03-04T10-38-05Z"])["venice_2025-03-04T10-38-05Z"] == []
    with pytest.raises(AccountError, match="at most"):
        s.check("x" * 20001)
    assert not Setup(tree, tmp_path, python=tmp_path / "none").available()
    with pytest.raises(AccountError, match="not available"):
        Setup(tree, tmp_path, python=tmp_path / "none").options()


def test_saved_profiles_never_overwrite(tree, tmp_path):
    s = Setup(tree, tmp_path / "root")
    s.save("polymer_unmasked", "# mine\nmethods: [{method: polymer, masked: false}]\n", "POLYMER alone,\nunmasked", "boss")
    text = (tree / "profiles/polymer_unmasked.yaml").read_text()
    assert text.startswith("# A processing profile") and "by boss" in text and "# POLYMER alone,\n# unmasked\n" in text and "# mine" not in text
    for name, body, says in (("standard", STANDARD, "already"), ("Bad name", STANDARD, "name"), ("x", "methods: [nope]", "unknown AC method")):
        with pytest.raises(AccountError, match=says):
            s.save(name, body, "", "boss")


def test_priority():
    who = {"permissions": ["request"]}
    assert check_priority(who, None) == "normal" and check_priority(who, "high") == "high"
    with pytest.raises(AccountError, match="urgent"):
        check_priority(who, "urgent")
    assert check_priority({"permissions": ["process_now"]}, "urgent") == "urgent"
    with pytest.raises(AccountError):
        check_priority(who, "asap")


@pytest.fixture
def made(tree, tmp_path, monkeypatch):
    root = tmp_path / "root"
    root.mkdir()
    accounts = Accounts(tmp_path / "a.sqlite")
    people = {n: accounts.join(accounts.invite(n, r), "a long password") for n, r in (("boss", "admin"), ("ann", "view download order request choose_setup ac_polymer datasets feature"), ("pat", "view download order request datasets feature"))}
    accounts.set_approver("pat", ["processing"])
    accounts.manage(accounts.user(people["boss"]), "starter", {"name": "pat", "on": True})
    monkeypatch.setattr(runs_module, "free_gb", lambda: 40)
    outbox.beat(root)
    return Runs(tree, root, accounts), accounts, lambda n: accounts.user(people[n]), root


def test_own_setup_written_and_queued_by_priority(made):
    runs, accounts, who, root = made
    ask = {"captures": [OSLO], "methods": ["dps"], "mask": False, "reason": "x", "priority": "high"}
    r = accounts.add_request(who("ann"), "processing", ask)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("pat"), r, "queue")
    runs.start(request, "queue")
    folder = root / "requests" / str(r)
    workflow = (folder / "workflow.yaml").read_text()
    assert f"profile: {folder}/request-{r}.yaml" in workflow and "masked: false" in (folder / f"request-{r}.yaml").read_text()
    jobs = sorted(p.name for p in (root / "queue").glob("*.job"))
    assert len(jobs) == 1 and jobs[0].startswith("1_") and jobs[0].endswith(f"_request-{r}.job")
    runs.set_priority(r, "low")
    assert [p.name[:2] for p in (root / "queue").glob("*.job")] == ["9_"]
    runs.set_priority(r, "normal")
    assert [p.name[:2] for p in (root / "queue").glob("*.job")] == ["20"]
    accounts.set_priority(r, "low", "pat")
    assert accounts.request(r)["data"]["priority"] == "low"
    assert any("priority low" in m["text"] for m in accounts.inbox(who("ann")))
    request = accounts.request(r)
    assert runs.units(request) == (1, 1)                                   # its own setup: one method


def test_the_server(made, tmp_path):
    from portal.web.serve import make_server
    from test_accounts import call
    runs, accounts, who, root = made
    (tmp_path / "catalog").mkdir()
    (tmp_path / "catalog/captures.json").write_text("{}")
    s = make_server(tmp_path / "catalog", port=0, reports=root / "reports", accounts=tmp_path / "a.sqlite", tree=runs.tree)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    session = {n: accounts.login(n, "a long password") for n in ("ann", "pat", "boss")}
    post = lambda n, action, data: (lambda r: (r[0], json.loads(r[1])))(call(s, "POST", "/api/" + action, data, session[n]))  # noqa: E731
    get = lambda n: (lambda r: (r[0], json.loads(r[1])))(call(s, "GET", "/api/setup", None, session.get(n)))  # noqa: E731
    assert get(None)[0] == 401
    status, out = get("ann")
    assert status == 200 and out["options"]["methods"] == [{"name": "machi"}] and out["may"]["save"] is False and out["may"]["urgent"] is False
    assert get("boss")[1]["may"] == {"save": True, "urgent": True, "reprocess": True, "experimental": True, "request": True, "process": True, "process_now": True, "choose_setup": True}
    status, out = post("ann", "setup/check", {"text": "methods: [polymer]", "captures": [VENICE, OSLO]})
    assert status == 200 and out["ok"] and out["processed"] == [VENICE]
    assert post("ann", "setup/check", {"text": "methods: [nope]"})[1]["ok"] is False
    ask = {"captures": [OSLO], "methods": ["machi"], "setup": "methods: [{method: polymer, masked: false}]", "reason": "x"}
    status, out = post("ann", "requests", {"kind": "processing", "data": ask})
    assert status == 200, out
    data = accounts.request(out["id"])["data"]
    assert (data["methods"], data["mask"], data["setup"]) == (["polymer"], False, ask["setup"])     # from the setup, not as sent
    status, out = post("ann", "requests", {"kind": "processing", "data": {**ask, "captures": [VENICE, OSLO]}})
    assert status == 400 and "1 of the captures have all the results" in out["error"] and "venice" in out["error"]
    assert "urgent" in post("ann", "requests", {"kind": "processing", "data": {**ask, "priority": "urgent"}})[1]["error"]
    assert "unknown AC method" in post("ann", "requests", {"kind": "processing", "data": {**ask, "setup": "methods: [nope]"}})[1]["error"]
    status, out = post("ann", "requests", {"kind": "processing", "data": {**ask, "setup": None, "profile": "full", "priority": "high"}})
    assert status == 200 and accounts.request(out["id"])["data"]["profile"] == "full"
    number = out["id"]
    assert post("ann", "requests/priority", {"id": number, "priority": "low"})[0] == 400        # who starts it sets it
    assert post("pat", "requests/priority", {"id": number, "priority": "urgent"})[0] == 400     # urgent: the permission
    assert post("pat", "requests/priority", {"id": number, "priority": "low"})[0] == 200        # who approves sets it
    assert post("boss", "requests/priority", {"id": number, "priority": "urgent"})[0] == 200
    assert accounts.request(number)["data"]["priority"] == "urgent"
    assert "permission setups" in post("ann", "setup/save", {"name": "mine", "text": "methods: [machi]"})[1]["error"]
    assert post("boss", "setup/save", {"name": "mine", "text": "methods: [machi]", "about": "Mine."}) == (200, {"ok": True})
    assert (runs.tree / "profiles/mine.yaml").is_file() and any(a["action"] == "save profile" for a in accounts.audit())
    assert post("boss", "setup/change", {"name": "mine", "text": "methods: [dps]", "about": "Now DPS."}) == (200, {"ok": True})
    assert "dps" in (runs.tree / "profiles/mine.yaml").read_text() and list((runs.tree / "profiles/.old").glob("mine.*.changed.yaml"))
    (runs.tree / "datasets/uses").mkdir(parents=True)
    (runs.tree / "datasets/uses/workflow.yaml").write_text("profile: ../../profiles/mine.yaml\n")
    assert "in use (dataset uses)" in post("boss", "setup/delete", {"name": "mine"})[1]["error"]
    (runs.tree / "datasets/uses/workflow.yaml").unlink()
    assert post("boss", "setup/delete", {"name": "mine"}) == (200, {"ok": True}) and not (runs.tree / "profiles/mine.yaml").exists()
    assert "cannot be deleted" in post("boss", "setup/delete", {"name": "standard"})[1]["error"]
    accounts.set_permissions("ann", accounts.user(session["ann"])["permissions"] + ["setups"])
    assert post("ann", "setup/save", {"name": "anns", "text": "methods: [machi]"}) == (200, {"ok": True})
    s.shutdown()


def test_with_the_real_workflow(tmp_path):
    pytest.importorskip("hypso_workflow.schema")
    import sys
    tree = tmp_path / "tree"
    (tree / "profiles").mkdir(parents=True)
    (tree / "profiles/standard.yaml").write_text(STANDARD)
    s = Setup(tree, tmp_path / "root", python=sys.executable)
    o = s.options()
    assert {m["name"] for m in o["methods"]} >= {"machi", "ocsmart"} and [p["name"] for p in o["profiles"]] == ["standard"]
    assert s.check("methods: [ocsmart]")["files"]["l2a"] == ["l2a.ocsmart"]
    assert s.todo(STANDARD, ["venice_1"]) == {"venice_1": ["l2a.machi", "l2a.dps", "l2a.ocsmart"]}



def test_slow_corrections_need_their_permission(tmp_path):
    """TODO 171: POLYMER, ACOLITE and toybox each need ac_<method>, also in a setup of one's own; the admins' default setup does not."""
    from types import SimpleNamespace

    import pytest
    from portal.web.accounts import AccountError, Accounts
    from portal.web.serve import Handler
    accounts = Accounts(tmp_path / "a.sqlite")
    setup = SimpleNamespace(available=lambda: False, profile_text=lambda name: name,
                            check=lambda text: {"ok": True, "settings": {"methods": [{"method": "polymer", "masked": True}]}})
    me = SimpleNamespace(runs=SimpleNamespace(setup=setup), accounts=accounts)
    me.with_setup = lambda *a: Handler.with_setup(me, *a)
    ask = {"captures": ["venice_1 HYPSO-2"], "methods": ["dps"], "setup": "methods: [polymer]", "reason": "x"}
    chooser = {"permissions": ["request", "choose_setup"]}
    with pytest.raises(AccountError, match="ac_polymer"):
        Handler.with_setup(me, chooser, dict(ask))
    with pytest.raises(AccountError, match="ac_acolite"):
        Handler.with_setup(me, chooser, {"captures": ask["captures"], "methods": ["acolite", "dps"], "reason": "x"})
    assert Handler.with_setup(me, {"permissions": ["request", "choose_setup", "ac_polymer"]}, dict(ask))["methods"] == ["polymer"]
    assert Handler.with_setup(me, {"permissions": ["request"]}, dict(ask))["methods"] == ["dps"]       # without choose_setup: the default setup, not its own
    standard = ["dps", "machi", "ocsmart"]
    out = Handler.with_setup(me, {"permissions": ["request", "ac_polymer"]}, {"captures": ask["captures"], "methods": [*standard, "polymer"], "reason": "x"})
    assert out["methods"] == [*standard, "polymer"] and "profile" not in out                                 # Also with: standard and POLYMER
    with pytest.raises(AccountError, match="ac_polymer"):
        Handler.with_setup(me, {"permissions": ["request"]}, {"captures": ask["captures"], "methods": [*standard, "polymer"], "reason": "x"})


def test_toybox_is_offered_with_its_permission(tmp_path):
    """TODO 175: toybox can be asked for beside the standard methods, with ac_toybox only."""
    from types import SimpleNamespace

    import pytest
    from portal.web.accounts import AccountError, Accounts
    from portal.web.serve import Handler
    accounts = Accounts(tmp_path / "a.sqlite")
    me = SimpleNamespace(runs=SimpleNamespace(setup=SimpleNamespace(available=lambda: False)), accounts=accounts)
    ask = {"captures": ["venice_1 HYPSO-2"], "methods": ["dps", "machi", "ocsmart", "toybox"], "reason": "x"}
    assert Handler.with_setup(me, {"permissions": ["request", "ac_toybox"]}, dict(ask))["methods"] == ask["methods"]
    with pytest.raises(AccountError, match="ac_toybox"):
        Handler.with_setup(me, {"permissions": ["request", "ac_polymer"]}, dict(ask))


def test_srem_is_offered_without_a_permission(tmp_path):
    """SREM (hypso-package's land correction, the user 2026-12-31) beside the standard methods: no permission, and the
    request gets a setup of its own (the standard one's methods and SREM), also for someone with the admins' default setup."""
    from types import SimpleNamespace

    import yaml
    from portal.web.accounts import Accounts
    from portal.web.serve import Handler
    from portal.web.setup import Setup
    accounts = Accounts(tmp_path / "a.sqlite")
    me = SimpleNamespace(runs=SimpleNamespace(setup=SimpleNamespace(available=lambda: False)), accounts=accounts)
    ask = {"captures": ["venice_1 HYPSO-2"], "methods": ["dps", "machi", "ocsmart", "srem"], "reason": "x"}
    for permissions in (["request"], ["request", "choose_setup"]):
        out = Handler.with_setup(me, {"permissions": permissions}, dict(ask))
        assert out["methods"] == ask["methods"] and "profile" not in out
    tree = tmp_path / "tree"
    (tree / "profiles").mkdir(parents=True)
    (tree / "profiles/standard.yaml").write_text("mask_flags: [land, saturated, corrupted]\nmethods: [{method: machi}, {method: dps}, {method: ocsmart}]\n")
    name, text = Setup(tree, tmp_path).profile_of({"methods": ask["methods"]})
    assert name == "" and {"method": "srem"} in yaml.safe_load(text)["methods"]

