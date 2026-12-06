import json

import pytest

from portal.web.accounts import AccountError, Accounts
from portal.web.hides import Hides, site_hides
from test_serve import get, server  # noqa: F401  (one capture, venice_1)
from test_usage import Clock


@pytest.fixture
def hides(tmp_path):
    accounts = Accounts(tmp_path / "a.sqlite", Clock())
    accounts.invite("ann", "viewer")
    accounts.invite("boss", "admin")
    return Hides(accounts)


def test_site_wide_and_own_hides(hides, tmp_path):
    a = hides.accounts
    ann, boss = a.person("ann"), a.person("boss")
    known = {"a", "b", "c"}
    hides.set(boss, "a", True, True, "  striping,\n whole scene ", known)
    hides.set(ann, "b", True, False, "clouds", known)
    with pytest.raises(AccountError):                                   # only admins hide for everyone
        hides.set(ann, "c", True, True, "", known)
    for bad in ((ann, "zzz", True), (ann, "a", "yes"), (ann, "a", 1)):
        with pytest.raises(AccountError):
            hides.set(*bad, False, "", known)
    seen = hides.lists(ann)
    assert seen["site"] == {"a": {"reason": "striping, whole scene", "time": Clock.now}} and set(seen["mine"]) == {"b"}
    assert hides.lists(boss)["site"]["a"]["by"] == "boss" and hides.lists(boss)["mine"] == {} and "changed_by" not in hides.lists(boss)["site"]["a"]
    a.invite("chief", "admin")                                          # any admin may change another's hide; who hid it stays
    hides.set(a.person("chief"), "a", True, True, "striping, whole scene", known)
    assert {k: v for k, v in hides.lists(boss)["site"]["a"].items() if k != "time"} == {"reason": "striping, whole scene", "by": "boss", "changed_by": "chief", "changed": Clock.now}
    assert "changed_by" not in hides.lists(ann)["site"]["a"]
    assert hides.lists(None) == {"site": seen["site"], "mine": {}} and hides.lists(ann, gone={"a", "b"}) == {"site": {}, "mine": {}}
    assert site_hides(tmp_path / "a.sqlite") == {"a": {"reason": "striping, whole scene", "time": Clock.now}}
    assert site_hides(tmp_path / "none.sqlite") == {}
    a.remove("boss")                                                    # site-wide hides stay when the admin goes
    assert set(hides.lists(ann)["site"]) == {"a"}
    a.remove("ann")                                                     # one's own go with the account
    with a._db() as db:
        assert db.execute("SELECT count(*) FROM own_hides").fetchone()[0] == 0
    hides.set({"id": 0, "role": "admin"}, "a", False, True, "", known)       # shown again by another admin
    assert hides.lists(None)["site"] == {}


def test_through_the_server(server, tmp_path):  # noqa: F811
    import http.client
    people = Accounts(tmp_path / "accounts.sqlite")
    ann = "session=" + people.join(people.invite("ann", "viewer"), "a long password")
    boss = "session=" + people.join(people.invite("boss", "admin"), "a long password")
    (tmp_path / "catalog" / "captures.json").write_text(json.dumps({"captures": [{"name": "venice_1", "datasets": [{"dataset": "d"}]}]}))

    def post(action, data, **headers):
        c = http.client.HTTPConnection("127.0.0.1", server)
        c.request("POST", "/api/" + action, json.dumps(data), {"Origin": f"http://127.0.0.1:{server}", "Host": f"127.0.0.1:{server}", "Content-Type": "application/json", **headers})
        r = c.getresponse()
        return r.status, json.loads(r.read())

    assert post("hidden/set", {"capture": "venice_1", "hide": True})[0] == 401
    assert post("hidden/set", {"capture": "venice_1", "hide": True, "everyone": True}, Cookie=ann)[0] == 400
    assert post("hidden/set", {"capture": "nowhere_1", "hide": True}, Cookie=ann)[0] == 400
    status, body = post("hidden/set", {"capture": "venice_1", "hide": True, "reason": "glint"}, Cookie=ann)
    assert status == 200 and body["mine"]["venice_1"]["reason"] == "glint" and body["site"] == {}
    status, body = post("hidden/set", {"capture": "venice_1", "hide": True, "everyone": True, "reason": "striping"}, Cookie=boss)
    assert status == 200 and body["site"]["venice_1"]["by"] == "boss"
    status, raw, _ = get(server, "/api/hidden")                                        # visitors see the site-wide ones, not who
    assert status == 200 and json.loads(raw)["site"]["venice_1"]["reason"] == "striping" and "by" not in json.loads(raw)["site"]["venice_1"]
    assert json.loads(get(server, "/api/hidden", Cookie=ann)[1])["mine"]["venice_1"]["reason"] == "glint"
    assert any(x["action"] == "hide for everyone" for x in people.audit(10))
    assert json.loads(get(server, "/catalog/captures.json")[1])["captures"][0]["name"] == "venice_1"     # still in the catalog: findable
    assert json.loads(get(server, "/api/my_data", Cookie=ann)[1])["hidden captures"][0]["reason"] == "glint"
    assert post("hidden/set", {"capture": "venice_1", "hide": False, "everyone": True}, Cookie=boss)[1]["site"] == {}


def test_an_older_table_gets_the_new_columns(tmp_path):
    accounts = Accounts(tmp_path / "a.sqlite", Clock())
    with accounts._db() as db:
        db.execute("CREATE TABLE site_hides (capture TEXT PRIMARY KEY, reason TEXT NOT NULL DEFAULT '', by INTEGER REFERENCES users(id) ON DELETE SET NULL, time REAL NOT NULL)")
        db.execute("INSERT INTO site_hides VALUES ('a', 'old', NULL, 1)")
    hides = Hides(accounts)
    assert hides.lists(None)["site"] == {"a": {"reason": "old", "time": 1}}
    Hides(accounts)                                                     # again: nothing to add
