"""Featured captures: admins and members choose and order them, everyone sees them; the static copies read them."""
import json

import pytest

from portal.web.accounts import AccountError, Accounts
from portal.web.featured import Featured, featured_list
from test_serve import get, server  # noqa: F401  (one capture, venice_1)
from test_usage import Clock


@pytest.fixture
def feat(tmp_path):
    accounts = Accounts(tmp_path / "a.sqlite", Clock())
    for name, role in (("ann", "view"), ("mel", "view download order request datasets feature"), ("boss", "admin")):
        accounts.invite(name, role)
    return Featured(accounts)


def test_choose_order_and_see(feat, tmp_path):
    a = feat.accounts
    ann, mel, boss = a.person("ann"), a.person("mel"), a.person("boss")
    known = {"a", "b", "c"}
    with pytest.raises(AccountError):                                   # viewers do not choose
        feat.set(ann, "a", True, "", known)
    for bad in ((mel, "zzz", True), (mel, "a", "yes"), (mel, "a", 1)):
        with pytest.raises(AccountError):
            feat.set(*bad, "", known)
    feat.set(mel, "a", True, "  a clear\n day ", known)
    feat.set(boss, "b", True, "", known)
    feat.set(boss, "c", True, "", known)
    assert [f["capture"] for f in feat.list(ann)] == ["a", "b", "c"] and feat.list(ann)[0]["note"] == "a clear day" and "by" not in feat.list(ann)[0]
    assert feat.list(boss)[0]["by"] == "mel"
    feat.set(mel, "a", True, "new note", known)                         # the note changes, the place stays
    assert [f["note"] for f in feat.list(None)][0] == "new note" and [f["capture"] for f in feat.list(None)] == ["a", "b", "c"]
    feat.order(mel, ["c", "a", "zzz"])
    assert [f["capture"] for f in feat.list(None)] == ["c", "a", "b"]
    with pytest.raises(AccountError):
        feat.order(ann, ["a"])
    assert [f["capture"] for f in feat.list(None, gone={"a"})] == ["c", "b"]
    feat.set(boss, "c", False, "", known)
    assert featured_list(tmp_path / "a.sqlite") == [{"capture": "a", "note": "new note"}, {"capture": "b", "note": ""}]
    assert featured_list(tmp_path / "none.sqlite") == []


def test_through_the_server(server, tmp_path):  # noqa: F811
    import http.client
    people = Accounts(tmp_path / "accounts.sqlite")
    ann = "session=" + people.join(people.invite("ann", "view"), "a long password")
    mel = "session=" + people.join(people.invite("mel", "view download order request datasets feature"), "a long password")
    (tmp_path / "catalog" / "captures.json").write_text(json.dumps({"captures": [{"name": "venice_1", "datasets": [{"dataset": "d"}]}]}))

    def post(action, data, **headers):
        c = http.client.HTTPConnection("127.0.0.1", server)
        c.request("POST", "/api/" + action, json.dumps(data), {"Origin": f"http://127.0.0.1:{server}", "Host": f"127.0.0.1:{server}", "Content-Type": "application/json", **headers})
        r = c.getresponse()
        return r.status, json.loads(r.read())

    assert post("featured/set", {"capture": "venice_1", "on": True})[0] == 401
    assert post("featured/set", {"capture": "venice_1", "on": True}, Cookie=ann)[0] == 400
    status, body = post("featured/set", {"capture": "venice_1", "on": True, "note": "glint-free"}, Cookie=mel)
    assert status == 200 and body["featured"][0]["capture"] == "venice_1"
    status, raw, _ = get(server, "/api/featured")
    assert status == 200 and json.loads(raw) == {"featured": [{"capture": "venice_1", "note": "glint-free", "time": json.loads(raw)["featured"][0]["time"]}], "may": False}
    assert json.loads(get(server, "/api/featured", Cookie=mel)[1])["may"] is True
    assert any(x["action"] == "feature" for x in people.audit(10))
    assert post("featured/order", {"captures": ["venice_1"]}, Cookie=mel)[0] == 200
    assert post("featured/set", {"capture": "venice_1", "on": False}, Cookie=mel)[1]["featured"] == []
