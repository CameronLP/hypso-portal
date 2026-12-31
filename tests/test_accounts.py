import http.client
import json
import threading

import pytest

from portal.web.accounts import AccountError, Accounts
from portal.web.serve import main, make_server


class Clock:
    now = 1000.0

    def __call__(self):
        return self.now


@pytest.fixture
def accounts(tmp_path):
    return Accounts(tmp_path / "private" / "a.sqlite", Clock())


def test_invitation_password_session(accounts):
    token = accounts.invite("Ann")
    with pytest.raises(AccountError):
        accounts.join(token, "short")
    session = accounts.join(token, "a long password")
    assert accounts.user(session)["name"] == "Ann" and accounts.user("x") is None and accounts.user(None) is None
    with pytest.raises(AccountError):
        accounts.join(token, "another password")                # once only
    assert accounts.user(accounts.login("ANN ", "a long password"))
    raw = accounts.path.read_bytes()
    assert b"a long password" not in raw and session.encode() not in raw
    assert accounts.path.stat().st_mode & 0o077 == 0
    accounts.change("ann", enabled=0)
    assert accounts.user(session) is None
    with pytest.raises(AccountError):
        accounts.login("ann", "a long password")


def test_expiry(accounts):
    token = accounts.invite("ann", "view download order request datasets feature")
    accounts.clock.now += 8 * 86400
    with pytest.raises(AccountError):
        accounts.join(token, "a long password")
    session = accounts.join(accounts.invite("ann", "view download order request datasets feature"), "a long password")
    accounts.clock.now += 31 * 86400
    assert accounts.user(session) is None


def test_guessing_is_slowed(accounts):
    accounts.join(accounts.invite("ann", "view download order request datasets feature"), "a long password")
    for _ in range(5):
        with pytest.raises(AccountError, match="wrong"):
            accounts.login("ann", "guess guess")
    with pytest.raises(AccountError, match="too many"):
        accounts.login("ann", "a long password")
    accounts.clock.now += 901
    assert accounts.login("ann", "a long password")


def test_password_change_ends_sessions_and_orders_are_private(accounts):
    a = accounts.join(accounts.invite("ann", "view download order request datasets feature"), "a long password")
    b = accounts.join(accounts.invite("bob", "view"), "a long password")
    ann, bob = accounts.user(a), accounts.user(b)
    order = accounts.save_order(ann, "mine", ["venice_1"], ["L1C"])
    assert accounts.orders(ann)[0]["items"] == ["venice_1"] and accounts.orders(bob) == []
    with pytest.raises(AccountError):
        accounts.delete_order(bob, order)
    with pytest.raises(AccountError):
        accounts.save_order(bob, "x", ["venice_1"], [])
    new = accounts.change_password(ann, "a long password", "another password")
    assert accounts.user(a) is None and accounts.user(new)


TARGET = {"name": "Oslofjord", "lat": 59.5, "lon": 10.6, "from": "2026-12-05", "to": "2026-12-20", "satellite": "HYPSO-2", "times": 2, "cloud": 30, "reason": "algae"}


def test_requests(accounts):
    ann = accounts.user(accounts.join(accounts.invite("ann", "view download order request datasets feature"), "a long password"))
    bob = accounts.user(accounts.join(accounts.invite("bob", "view"), "a long password"))
    a = accounts.add_request(ann, "target", TARGET)
    b = accounts.add_request(ann, "processing", {"captures": ["venice_2025-03-04T10-38-05Z HYPSO-2"], "methods": ["dps"], "reason": "test"})
    assert [r["id"] for r in accounts.requests(ann)] == [b, a] and accounts.requests(bob) == [] and len(accounts.requests()) == 2
    for kind, change in (("target", {"lat": 95}), ("target", {"lon": float("nan")}), ("target", {"lat": True}), ("target", {"to": "2026-01-01"}), ("target", {"reason": ""}),
                         ("target", {"name": "x" * 99}), ("processing", {}), ("nothing", {})):
        with pytest.raises(AccountError):
            accounts.add_request(ann, kind, {**TARGET, **change})
    for captures, methods in (([], ["dps"]), (["../x y"], ["dps"]), (["venice_1 HYPSO-2"], ["rm"]), ("venice_1 HYPSO-2", ["dps"]), (["venice_1"], ["dps"]), (["venice_1 HYPSO-3"], ["dps"])):
        with pytest.raises(AccountError):
            accounts.add_request(ann, "processing", {"captures": captures, "methods": methods, "reason": "x"})
    with pytest.raises(AccountError):
        accounts.add_request(bob, "target", TARGET)
    ask = {"captures": ["venice_1 HYPSO-2"], "methods": ["dps"], "reason": "x"}
    with pytest.raises(AccountError, match="not on the servers"):
        accounts.add_request(ann, "processing", ask, lambda satellite, name: satellite == "HYPSO-1")
    accounts.withdraw_request(ann, accounts.add_request(ann, "processing", ask, lambda satellite, name: (satellite, name) == ("HYPSO-2", "venice_1")))
    with pytest.raises(AccountError):
        accounts.withdraw_request(bob, a)
    accounts.set_request(a, "accepted", "planned")
    with pytest.raises(AccountError):
        accounts.withdraw_request(ann, a)
    accounts.withdraw_request(ann, b)
    assert [(r["status"], r["note"]) for r in accounts.requests(ann)] == [("accepted", "planned")]
    # who answers that kind (or an admin) can remove a request; not one queued or running (TODO 65)
    eve = accounts.user(accounts.join(accounts.invite("eve", "admin"), "a long password"))
    for who in (ann, bob, {**ann, "approves": ["processing"]}):
        with pytest.raises(AccountError):
            accounts.delete_request(who, a)
    accounts.set_request(a, "queued")
    with pytest.raises(AccountError, match="queued"):
        accounts.delete_request({**bob, "approves": ["target"]}, a)
    accounts.set_request(a, "done")
    accounts.delete_request(eve, a)
    assert accounts.requests(ann) == []


@pytest.fixture
def server(tmp_path, request):
    (tmp_path / "catalog").mkdir()
    (tmp_path / "catalog" / "captures.json").write_text("{}")
    s = make_server(tmp_path / "catalog", port=0, reports=tmp_path / "r", accounts=tmp_path / "a.sqlite", require_login=getattr(request, "param", False))
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield s
    s.shutdown()


def call(server, method, path, data=None, cookie=None, origin="own", kind="application/json"):
    port = server.server_address[1]
    c = http.client.HTTPConnection("127.0.0.1", port)
    headers = {"Cookie": f"session={cookie}"} if cookie else {}
    if method == "POST":
        headers |= {"Content-Type": kind}
        if origin:
            headers["Origin"] = f"http://127.0.0.1:{port}" if origin == "own" else origin
    c.request(method, path, json.dumps(data) if data is not None else None, headers)
    r = c.getresponse()
    body = r.read()
    return r.status, body, r.getheader("Set-Cookie") or ""


def test_api(server):
    token = server.portal.accounts.invite("ann", "view download order request datasets feature")
    status, _, cookie = call(server, "POST", "/api/join", {"token": token, "password": "a long password"})
    assert status == 200 and "HttpOnly" in cookie and "SameSite=Strict" in cookie
    session = cookie.split(";")[0].split("=", 1)[1]
    assert json.loads(call(server, "GET", "/api/me", cookie=session)[1])["user"] == {"name": "ann", "role": "user", "api_only": False, "permissions": ["view", "download", "order", "request", "datasets", "feature"], "approves": [], "publishes": False, "starts": False, "decide": 0, "answers": 0, "inbox": 0}
    assert json.loads(call(server, "GET", "/api/me")[1])["user"] is None
    order = {"name": "o", "items": ["a"], "kinds": []}
    for bad in ({"origin": None}, {"origin": "http://evil.example"}, {"kind": "text/plain"}):
        assert call(server, "POST", "/api/orders", order, session, **bad)[0] == 403
    assert call(server, "POST", "/api/orders", order)[0] == 401
    assert call(server, "POST", "/api/orders", order, session)[0] == 200
    assert call(server, "POST", "/api/orders", [1], session)[0] == 400
    assert call(server, "POST", "/api/login", {"name": ["x"], "password": 1})[0] == 400
    assert call(server, "POST", "/api/nothing", {}, session)[0] == 404
    assert call(server, "POST", "/api/logout", {}, session)[0] == 200
    assert call(server, "GET", "/api/orders", cookie=session)[0] == 401
    assert call(server, "GET", "/catalog/captures.json")[0] == 200          # open without --require-login


@pytest.mark.parametrize("server", [True], indirect=True)
def test_required_login_hides_everything_but_the_page(server):
    for path in ("/catalog/captures.json", "/reports/available.json", "/files/d/c/f", "/reports/places.json"):
        assert call(server, "GET", path)[0] == 401 and call(server, "HEAD", path)[0] == 401
    assert call(server, "GET", "/")[0] == 200 and call(server, "GET", "/app.js")[0] == 200
    _, _, cookie = call(server, "POST", "/api/join", {"token": server.portal.accounts.invite("ann", "view download order request datasets feature"), "password": "a long password"})
    assert call(server, "GET", "/catalog/captures.json", cookie=cookie.split(";")[0].split("=", 1)[1])[0] == 200


def test_other_machines_need_https(capsys):
    with pytest.raises(SystemExit):
        main(["--host", "0.0.0.0"])


def test_managing_accounts(accounts):
    boss = accounts.user(accounts.join(accounts.invite("boss", "admin"), "a long password"))
    ann = accounts.user(accounts.join(accounts.invite("ann", "view download order request datasets feature"), "a long password"))
    with pytest.raises(AccountError, match="only admins"):
        accounts.manage(ann, "invite", {"name": "x", "permissions": "admin"})
    with pytest.raises(AccountError, match="e-mail address"):                    # every account but an admin's has an address
        accounts.manage(boss, "invite", {"name": "New", "permissions": "view"})
    token = accounts.manage(boss, "invite", {"name": "New", "permissions": "view", "email": "new@example.org"})["token"]
    assert accounts.user(accounts.join(token, "a long password"))["role"] == "user" and accounts.user(accounts.login("New", "a long password"))["permissions"] == ["view"]
    assert accounts.manage(boss, "invite", {"name": "chief", "permissions": "admin"})["token"]          # an admin's is optional
    with pytest.raises(AccountError, match="no e-mail address"):
        accounts.manage(boss, "permissions", {"name": "chief", "permissions": "view download order request datasets feature".split()})
    assert accounts.needs_email(ann) and not accounts.needs_email(boss)
    accounts.set_settings(ann, {"email": "ann@example.org"})
    assert not accounts.needs_email(ann)
    with pytest.raises(AccountError, match="needs an e-mail address"):
        accounts.set_settings(ann, {"email": ""})
    accounts.set_settings(boss, {"email": "boss@example.org"})
    accounts.set_settings(boss, {"email": ""})                                   # an admin may have none
    assert next(u for u in accounts.users() if u["name"] == "ann")["email"] == "ann@example.org"
    accounts.manage(boss, "permissions", {"name": "ann", "permissions": "view".split()})
    accounts.manage(boss, "enabled", {"name": "ann", "enabled": 0})
    with pytest.raises(AccountError):
        accounts.login("ann", "a long password")
    accounts.manage(boss, "enabled", {"name": "ann", "enabled": 1})
    again = accounts.manage(boss, "reset", {"name": "ann"})["token"]
    assert accounts.join(again, "another password")
    for action, data in (("permissions", {"name": "boss", "permissions": "view".split()}), ("enabled", {"name": "boss", "enabled": 0}), ("remove", {"name": "boss"}),
                         ("invite", {"name": "ann"}), ("remove", {"name": "nobody"}), ("permissions", {"name": "ann", "permissions": "god".split()}), ("shell", {}), ("decide", {"id": True}), ("decide", {"id": 99, "status": "done"})):
        with pytest.raises(AccountError):
            accounts.manage(boss, action, data)
    r = accounts.add_request(accounts.user(accounts.login("new", "a long password")) | {"role": "view download order request datasets feature", "permissions": ["view", "download", "order", "request", "datasets"]}, "target", TARGET)
    accounts.manage(boss, "decide", {"id": r, "status": "rejected", "note": "no pass"})
    assert accounts.requests()[0]["status"] == "rejected"
    accounts.manage(boss, "remove", {"name": "new"})
    assert "new" not in [u["name"] for u in accounts.users()] and accounts.requests() == []
    assert [a["action"] for a in accounts.audit()][:2] == ["remove", "decide"]


def test_admin_api_is_for_admins(server):
    a = server.portal.accounts
    boss = a.join(a.invite("boss", "admin"), "a long password")
    ann = a.join(a.invite("ann"), "a long password")
    for cookie, status in ((None, 401), (ann, 403)):
        assert call(server, "GET", "/api/admin", cookie=cookie)[0] == status
        assert call(server, "POST", "/api/admin/invite", {"name": "x", "role": "admin"}, cookie)[0] == status
        assert call(server, "POST", "/api/admin/run", {"job": "index"}, cookie)[0] == status
    a.add_request(a.user(ann) | {"role": "view download order request datasets feature", "permissions": ["view", "download", "order", "request", "datasets"]}, "target", TARGET)
    status, body, _ = call(server, "GET", "/api/admin", cookie=boss)
    assert status == 200 and {"users", "jobs", "audit", "system"} <= set(json.loads(body)) and b"scrypt" not in body
    assert json.loads(body)["request_states"] == [{"kind": "target", "status": "new"}]   # the overview's counts, without the requests' captures
    assert call(server, "POST", "/api/admin/invite", {"name": "x", "role": "view download order request datasets feature"}, boss, origin="http://evil.example")[0] == 403
    assert call(server, "POST", "/api/admin/run", {"job": "rm -rf"}, boss)[0] == 400
    assert call(server, "POST", "/api/admin/regenerate", {"captures": ["venice_2026-01-01T00-00-00Z"]}, ann)[0] == 403
    status, body, _ = call(server, "POST", "/api/admin/regenerate", {"captures": ["venice_2026-01-01T00-00-00Z"]}, boss)
    assert status == 400 and b"not in the catalog" in body
    assert call(server, "POST", "/api/admin/regenerate", {"captures": "x; rm"}, boss)[0] == 400
    assert call(server, "GET", "/api/admin/users", cookie=boss)[0] == 404


def test_approvers(accounts):
    def person(name, role="view download order request datasets feature", kinds=()):
        session = accounts.join(accounts.invite(name, role), "a long password")
        accounts.set_approver(name, list(kinds))
        return lambda: accounts.user(session)
    ann, pat, pru, boss = person("ann"), person("pat", "view download order request datasets feature", ["target"]), person("pru", "view", ["processing", "target"]), person("boss", "admin")
    r = accounts.add_request(ann(), "target", TARGET)
    own = accounts.add_request(pat(), "target", TARGET)
    texts = lambda who: [m["text"] for m in accounts.inbox(who())]  # noqa: E731
    assert accounts.counts(pat()) == {"decide": 1, "answers": 0, "inbox": 2} and accounts.counts(pru())["decide"] == 2 and accounts.counts(ann())["decide"] == 0 and accounts.counts(boss())["decide"] == 0
    assert [x["id"] for x in accounts.to_decide(pat())] == [r] and {x["id"] for x in accounts.to_decide(boss())} == {r, own}
    for who, args in ((ann, (r, True, "")), (boss, (r, True, "")), (pat, (own, True, "")), (pat, (r, False, " ")), (pat, (r, "yes", "")), (pat, (True, True, "")), (pat, (99, True, ""))):
        with pytest.raises(AccountError):
            accounts.decide(who(), *args)
    accounts.decide(pat(), r, True, "pass on Friday")
    with pytest.raises(AccountError, match="already"):
        accounts.decide(pru(), r, False, "no")
    assert accounts.counts(ann()) == {"decide": 0, "answers": 1, "inbox": 2}
    assert texts(ann) == [f"Your request {r} (target Oslofjord) was approved by pat. pass on Friday.", f"Your request {r} was received: target Oslofjord"]
    assert texts(pru)[-1] == f"New request {r} from ann: target Oslofjord" and len(texts(boss)) == 2
    accounts.read_messages(ann(), accounts.inbox(ann())[0]["id"])
    assert accounts.counts(ann())["inbox"] == 1
    accounts.delete_messages(ann())
    assert len(texts(ann)) == 1
    accounts.read_messages(pat(), accounts.inbox(ann())[0]["id"])            # not theirs
    assert accounts.counts(ann())["inbox"] == 1
    mine = accounts.requests(ann())[0]
    assert (mine["status"], mine["note"], mine["decided_by"]) == ("accepted", "pass on Friday", "pat")
    accounts.seen(ann())
    assert accounts.counts(ann())["answers"] == 0
    accounts.manage(boss(), "approver", {"name": "pat", "kinds": []})
    assert pat()["approves"] == [] and accounts.to_decide(pat()) == []
    for bad in ("target", ["admin"], None):
        with pytest.raises(AccountError):
            accounts.manage(boss(), "approver", {"name": "pat", "kinds": bad})


def test_databases_made_before_get_the_new_columns(tmp_path):
    import sqlite3
    db = sqlite3.connect(tmp_path / "a.sqlite")
    db.executescript("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, role TEXT NOT NULL, password TEXT, enabled INTEGER NOT NULL DEFAULT 1, created REAL NOT NULL, last_login REAL);"
                     "INSERT INTO users (name, role, created) VALUES ('old', 'member', 1);"
                     "CREATE TABLE requests (id INTEGER PRIMARY KEY, user INTEGER NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL, created REAL NOT NULL, status TEXT NOT NULL DEFAULT 'new', note TEXT NOT NULL DEFAULT '', changed REAL);")
    db.close()
    a = Accounts(tmp_path / "a.sqlite")
    assert Accounts(tmp_path / "a.sqlite").users()[0]["approves"] == "" and a.user(a.join(a.invite("old"), "a long password"))["approves"] == []


def test_profile_settings_my_data_and_deleting_oneself(accounts):
    sessions = {n: accounts.join(accounts.invite(n, r), "a long password") for n, r in (("boss", "admin"), ("ann", "view download order request datasets feature"), ("pat", "view download order request datasets feature"))}
    boss, ann, pat = (accounts.user(sessions[n]) for n in ("boss", "ann", "pat"))
    accounts.set_approver("pat", ["target"])
    accounts.set_profile(ann, {"full_name": " Ann A ", "affiliation": "NTNU", "contact_email": "ann@example.org", "website": "https://example.org", "about": "a\nb", "other": "x"})
    accounts.set_settings(ann, {"email": "private@example.org", "email_notices": True})
    p = accounts.profile(ann)
    assert p["profile"]["full_name"] == "Ann A" and "other" not in p["profile"] and p["settings"] == {"email": "private@example.org", "email_verified": False, "email_notices": True}
    for bad in ({"website": "javascript:alert(1)"}, {"contact_email": "x"}, {"full_name": "x" * 101}, {"about": 5}, {"phone": "1\x00"}):
        with pytest.raises(AccountError):
            accounts.set_profile(ann, bad)
    with pytest.raises(AccountError):
        accounts.set_settings(ann, {"email": "a b@c.d"})
    accounts.add_request(ann, "target", TARGET)
    shown = accounts.to_decide(accounts.user(sessions["pat"]))[0]
    assert shown["profile"]["affiliation"] == "NTNU" and "private@example.org" not in json.dumps(shown)
    mine = json.dumps(accounts.my_data(ann))
    assert "private@example.org" in mine and "Oslofjord" in mine and "scrypt" not in mine
    with pytest.raises(AccountError, match="wrong"):
        accounts.delete_me(ann, "no")
    accounts.delete_me(ann, "a long password")
    assert accounts.user(sessions["ann"]) is None and accounts.requests() == []
    with accounts._db() as db:
        assert db.execute("SELECT count(*) FROM profiles").fetchone()[0] == 0
    with pytest.raises(AccountError, match="admins cannot"):
        accounts.delete_me(boss, "a long password")


def test_datasets_of_users(accounts):
    sessions = {n: accounts.join(accounts.invite(n, r), "a long password") for n, r in (("boss", "admin"), ("ann", "view download order request datasets feature"), ("pat", "view download order request datasets feature"), ("vic", "view"))}
    who = lambda n: accounts.user(sessions[n])  # noqa: E731
    seen = lambda n: {x["name"] for x in accounts.sets(who(n) if n else None)}  # noqa: E731
    a = accounts.add_set(who("ann"), {"name": " Mine ", "captures": ["venice_1", "venice_2", "venice_1"]})
    assert seen("ann") == {"Mine"} and seen("pat") == seen(None) == seen("boss") == set()
    assert accounts.sets(who("ann"))[0]["captures"] == ["venice_1", "venice_2"]
    for bad in (lambda: accounts.add_set(who("vic"), {"name": "x"}), lambda: accounts.add_set(who("ann"), {"name": "x", "everyone": True}), lambda: accounts.add_set(who("ann"), {"name": ""}),
                lambda: accounts.add_set(who("ann"), {"name": "x", "captures": ["../../etc"]}), lambda: accounts.change_set(who("ann"), {"id": a, "name": "x", "everyone": True}),
                lambda: accounts.set_items(who("pat"), {"id": a, "add": ["x_1"]}), lambda: accounts.delete_set(who("pat"), a), lambda: accounts.delete_set(who("boss"), a),
                lambda: accounts.share_set(who("ann"), {"id": a, "user": "nobody"}), lambda: accounts.share_set(who("ann"), {"id": a, "user": "ann"}), lambda: accounts.share_set(who("pat"), {"id": a, "user": "pat"})):
        with pytest.raises(AccountError):
            bad()
    accounts.share_set(who("ann"), {"id": a, "user": "Pat"})
    assert seen("pat") == {"Mine"} and accounts.inbox(who("pat"))[0]["text"] == "ann shares the dataset Mine with you" and accounts.sets(who("pat"))[0]["people"] == []
    with pytest.raises(AccountError):
        accounts.set_items(who("pat"), {"id": a, "add": ["x_1"]})
    accounts.share_set(who("ann"), {"id": a, "user": "pat", "edit": True})
    accounts.set_items(who("pat"), {"id": a, "add": ["x_1"], "remove": ["venice_2"]})
    assert accounts.sets(who("ann"))[0]["captures"] == ["venice_1", "x_1"] and len(accounts.inbox(who("pat"))) == 1
    with pytest.raises(AccountError):
        accounts.change_set(who("pat"), {"id": a, "name": "stolen"})
    accounts.share_set(who("ann"), {"id": a, "user": "pat", "off": True})
    assert seen("pat") == set()
    accounts.manage(who("boss"), "publisher", {"name": "ann", "on": True})
    accounts.change_set(who("ann"), {"id": a, "name": "Open", "everyone": True})
    assert seen(None) == seen("vic") == {"Open"} and accounts.sets(None)[0]["edit"] is False
    with pytest.raises(AccountError):
        accounts.set_items(who("boss"), {"id": a, "add": ["y_1"]})
    b = accounts.add_set(who("boss"), {"name": "Official", "everyone": True})
    accounts.delete_set(who("boss"), a)
    assert seen(None) == {"Official"}
    accounts.share_set(who("boss"), {"id": b, "user": "vic"})
    accounts.remove("vic")
    accounts.remove("boss")
    assert seen(None) == set()


def test_editing_requests(accounts):
    sessions = {n: accounts.join(accounts.invite(n, r), "a long password") for n, r in (("boss", "admin"), ("ann", "view download order request datasets feature"), ("pat", "view download order request datasets feature"), ("eve", "view download order request datasets feature"))}
    who = lambda n: accounts.user(sessions[n])  # noqa: E731
    accounts.set_approver("pat", ["processing"])
    ask = {"captures": ["venice_1 HYPSO-2"], "methods": ["dps"], "mask": True, "reason": "x"}
    r, t = accounts.add_request(who("ann"), "processing", ask), accounts.add_request(who("ann"), "target", TARGET)
    accounts.edit_request(who("ann"), r, {**ask, "methods": ["dps", "machi"]})
    now = accounts.request(r)
    assert now["data"]["methods"] == ["dps", "machi"] and now["edited_by"] == "ann" and "ann changed request" in accounts.inbox(who("pat"))[0]["text"]
    for n, number, data in (("eve", r, ask), ("pat", t, TARGET), ("ann", r, {**ask, "methods": ["rm"]}), ("ann", r, {**ask, "captures": []}), ("ann", 99, ask), ("ann", True, ask)):
        with pytest.raises(AccountError):
            accounts.edit_request(who(n), number, data)
    with pytest.raises(AccountError, match="not on the servers"):
        accounts.edit_request(who("ann"), r, {**ask, "captures": ["no_1 HYPSO-2"]}, lambda satellite, name: False)
    accounts.decide(who("pat"), r, True, "")
    with pytest.raises(AccountError):
        accounts.edit_request(who("ann"), r, ask)                   # answered
    accounts.edit_request(who("pat"), r, {**ask, "methods": ["ocsmart"]})
    assert accounts.inbox(who("ann"))[0]["text"].endswith("was changed by pat: methods")
    accounts.edit_request(who("boss"), t, {**TARGET, "times": 5})
    accounts.claim_start(who("boss"), r, "queue")
    for n in ("pat", "boss"):
        with pytest.raises(AccountError):
            accounts.edit_request(who(n), r, ask)                   # under way


def test_limits_of_orders(tmp_path):
    now = [1000.0]
    a = Accounts(tmp_path / "limits.sqlite", clock=lambda: now[0])
    boss, ann = (a.user(a.join(a.invite(n, r), "a long password")) for n, r in (("boss", "admin"), ("ann", "view download order request datasets feature")))
    many = [f"c_{k}" for k in range(150)]
    assert a.order_limits(ann) == {"max": 100, "wait": 0, "until": 0} == a.order_limits(None) and a.order_limits(boss)["max"] == 0
    for act in (lambda: a.place_order(ann, many, ["L1C"]), lambda: a.save_order(ann, "x", many, ["L1C"])):
        with pytest.raises(AccountError, match="at most 100"):
            act()
    a.place_order(boss, many, ["L1C"])
    a.manage(boss, "limits", {"order_max": 5, "order_wait": 30})
    a.place_order(ann, many[:5], ["L1C"])
    a.place_order(ann, many[:5][::-1], ["L1C"])                       # the same order
    with pytest.raises(AccountError, match="possible in 30 min"):
        a.place_order(ann, many[:4], ["L1C"])
    assert a.order_limits(ann)["until"] == 1000 + 1800
    now[0] += 1801
    a.place_order(ann, many[:4], ["L1C"])
    a.manage(boss, "user_limits", {"name": "ann", "order_max": 0, "order_wait": 0})
    a.place_order(ann, many, ["L1C"])
    a.manage(boss, "user_limits", {"name": "ann", "order_max": 2, "order_wait": None})
    assert a.order_limits(ann)["max"] == 2 and a.order_limits(ann)["wait"] == 30
    for bad in ({"order_max": -1, "order_wait": 0}, {"order_max": "5", "order_wait": 0}, {"order_max": True, "order_wait": 0}, {"order_max": 5}, {"order_max": 9999, "order_wait": 0}):
        with pytest.raises(AccountError):
            a.manage(boss, "limits", bad)
    with pytest.raises(AccountError, match="only admins"):
        a.manage(ann, "limits", {"order_max": 0, "order_wait": 0})


def test_asking_for_an_account(tmp_path):
    now = [1e6]
    a = Accounts(tmp_path / "ask.sqlite", clock=lambda: now[0])
    boss, vic = (a.user(a.join(a.invite(n, r), "a long password")) for n, r in (("boss", "admin"), ("vic", "view")))
    good = {"name": "New.One", "full_name": "New One", "affiliation": "X", "contact_email": "new@example.org", "permissions": ["view", "download"], "reason": "science"}
    for bad in ({"reason": " "}, {"contact_email": "no"}, {"full_name": ""}, {"name": "x y"}, {"reason": "x" * 1001}, {"permissions": ["admin"]}, {"permissions": ["fly"]}):
        with pytest.raises(AccountError):
            a.ask_account(None, {**good, **bad}, "1.2.3.4")
    a.ask_account(None, {**good, "website": "http://spam"}, "1.2.3.4")                        # a program: nothing is kept
    assert a.account_requests() == []
    for _ in range(3):
        a.ask_account(None, good, "5.6.7.8")
    with pytest.raises(AccountError, match="too many"):
        a.ask_account(None, good, "5.6.7.8")
    now[0] += 3601
    a.ask_account(None, {**good, "name": "other"}, "5.6.7.8")
    a.ask_account(vic, {"permissions": ["download"], "reason": "files"})
    a.ask_account(vic, {"permissions": ["view", "download", "order"], "reason": "files"})       # what it has already is left out; the newest counts
    for done in (boss, {**vic, "permissions": ["view", "download", "order"]}):
        with pytest.raises(AccountError, match="already"):
            a.ask_account(done, {"permissions": ["download"], "reason": "x"})
    asks = a.account_requests()
    assert [(r["name"], r["permissions"], r["has"]) for r in asks] == [("New.One", ["view", "download"], False)] * 3 + [("other", ["view", "download"], False), ("vic", ["download", "order"], True)]
    assert len(a.inbox(boss)) == 6 and a.users()[0]["name"] == "boss" and len(a.users()) == 2    # asking makes no account
    out = a.manage(boss, "account_answer", {"id": asks[0]["id"], "approve": True, "permissions": "view download", "name": ""})
    person = a.user(a.join(out["token"], "a long password"))
    assert person["role"] == "user" and person["permissions"] == ["view", "download"] and a.profile(person)["profile"]["contact_email"] == "new@example.org"
    with pytest.raises(AccountError, match="taken"):
        a.manage(boss, "account_answer", {"id": asks[1]["id"], "approve": True, "permissions": "view download order request datasets feature"})
    with pytest.raises(AccountError):
        a.manage(boss, "account_answer", {"id": asks[1]["id"], "approve": True, "permissions": "admin", "name": "else"})
    a.manage(boss, "account_answer", {"id": asks[1]["id"], "approve": False})
    a.manage(boss, "account_answer", {"id": asks[4]["id"], "approve": True, "permissions": ["download"]})      # the admin may give less
    assert next(u for u in a.users() if u["name"] == "vic")["permissions"] == ["view", "download"] and "permissions download now" in a.inbox(vic)[0]["text"]
    with pytest.raises(AccountError, match="only admins"):
        a.manage(person, "account_answer", {"id": asks[2]["id"], "approve": True})
    assert "new@example.org" not in str(a.audit())
    now[0] += 91 * 86400
    assert a.account_requests() == []
    a.manage(boss, "options", {"account_requests": False})
    with pytest.raises(AccountError, match="cannot be asked"):
        a.ask_account(None, good, "9.9.9.9")


def test_old_roles_and_flags_become_permissions(tmp_path):
    # an accounts file from before the permissions: everyone keeps exactly what they could do
    import sqlite3
    db = sqlite3.connect(tmp_path / "a.sqlite")
    db.executescript("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, role TEXT NOT NULL, password TEXT, enabled INTEGER NOT NULL DEFAULT 1, created REAL NOT NULL, last_login REAL,"
                     " approves TEXT NOT NULL DEFAULT '', publishes INTEGER NOT NULL DEFAULT 0, starts INTEGER NOT NULL DEFAULT 0);"
                     "INSERT INTO users (name, role, created) VALUES ('vv', 'viewer', 1), ('dd', 'downloader', 1), ('mm', 'member', 1), ('aa', 'admin', 1);"
                     "INSERT INTO users (name, role, created, approves, publishes, starts) VALUES ('pp', 'member', 1, 'processing target', 1, 1);")
    db.close()
    a = Accounts(tmp_path / "a.sqlite")
    got = {u["name"]: (u["role"], u["permissions"]) for u in a.users()}               # user or admin; the old roles become their permissions
    assert got == {"vv": ("user", ["view"]), "dd": ("user", ["view", "download"]), "mm": ("user", ["view", "download", "order", "request", "datasets", "feature", "choose_setup", "ac_polymer", "ac_acolite"]),
                   "aa": ("admin", ["admin"]),
                   "pp": ("user", ["view", "download", "order", "request", "datasets", "feature", "publish", "approve_processing", "approve_target", "start_processing", "choose_setup", "ac_polymer", "ac_acolite"])}
    p = a.user(a.join(a.invite("pp"), "a long password"))
    assert p["approves"] == ["processing", "target"] and p["publishes"] and p["starts"]
    boss = a.user(a.join(a.invite("aa"), "a long password"))
    assert boss["approves"] == [] and boss["publishes"] and boss["starts"] and "start_processing" in boss["permissions"]


def test_permissions(accounts):
    from portal.web.accounts import level
    sessions = {n: accounts.join(accounts.invite(n, r), "a long password") for n, r in (("boss", "admin"), ("ann", "view download order request datasets feature"))}
    boss = accounts.user(sessions["boss"])
    ann = lambda: accounts.user(sessions["ann"])  # noqa: E731
    accounts.set_settings(ann(), {"email": "ann@example.org"})
    # one by one: a custom mix; the old flags follow
    accounts.manage(boss, "permissions", {"name": "ann", "permissions": ["view", "download", "approve_target"]})
    assert ann()["role"] == "user" and ann()["permissions"] == ["view", "download", "approve_target"] and ann()["approves"] == ["target"] and level(ann()["permissions"]) == "download"     # a preset and an extra
    accounts.manage(boss, "permissions", {"name": "ann", "permissions": ["view", "download", "order", "approve_target"]})
    assert ann()["role"] == "user" and level(ann()["permissions"]) == "order"                     # orders, but no requests or datasets
    with pytest.raises(AccountError):
        accounts.add_request(ann(), "target", TARGET)
    with pytest.raises(AccountError):
        accounts.add_set(ann(), {"name": "x", "captures": []})
    # the whole set at once
    accounts.manage(boss, "permissions", {"name": "ann", "permissions": "view download order request datasets feature approve_target".split()})
    assert ann()["role"] == "user" and ann()["approves"] == ["target"] and "request" in ann()["permissions"]
    accounts.manage(boss, "publisher", {"name": "ann", "on": True})
    assert ann()["publishes"] and {"order", "request", "datasets"} <= accounts.permissions("ann")
    # admin is everything, and is labelled admin however it was given
    accounts.manage(boss, "permissions", {"name": "ann", "permissions": ["admin"]})
    assert ann()["role"] == "admin" and ann()["starts"] and accounts.admins() == 2
    for bad in (["fly"], "view", None):
        with pytest.raises(AccountError):
            accounts.manage(boss, "permissions", {"name": "ann", "permissions": bad})
    with pytest.raises(AccountError):                      # not one's own
        accounts.manage(boss, "permissions", {"name": "boss", "permissions": ["view"]})


def test_permissions_on_the_command_line(accounts, capsys):
    from portal.web.accounts import main
    accounts.invite("ann", "view")
    main(["--accounts", str(accounts.path), "permissions", "ann", "+download", "+publish"])
    assert capsys.readouterr().out.strip() == "ann: user: view download publish"
    main(["--accounts", str(accounts.path), "permissions", "ann", "view"])
    assert capsys.readouterr().out.strip() == "ann: user: view"


def test_names_with_capitals(tmp_path):
    from portal.web.accounts import Accounts, AccountError
    a = Accounts(tmp_path / "a.sqlite")
    a.invite("boss", "admin")
    admin = {"name": "boss", "role": "admin"}
    token = a.invite("AnnaK", "view download order request datasets feature")
    a.join(token, "a long enough password")
    assert [u["name"] for u in a.users() if u["name"] != "boss"] == ["AnnaK"]          # kept as given
    assert a.login("annak", "a long enough password") and a.login("ANNAK", "a long enough password")   # signed in in any capitals
    with pytest.raises(AccountError):
        a.login("annak", "wrong password")
    a.invite("annak", "view download order request datasets feature")                                                         # the same account: a new link, not a second account
    assert [u["name"] for u in a.users()].count("AnnaK") == 1 and len(a.users()) == 2
    assert a.permissions("ANNAK") == a.permissions("AnnaK")
    a.manage(admin, "expiry", {"name": "annak", "expires": None})
    a.remove("aNNak")
    assert [u["name"] for u in a.users()] == ["boss"]


def test_banner(accounts):
    assert accounts.banner() == ""
    assert accounts.set_banner("  Runs on a test machine;\n the address   may change. ") == "Runs on a test machine; the address may change."
    assert accounts.banner() == "Runs on a test machine; the address may change."
    with pytest.raises(AccountError):
        accounts.set_banner("x" * 501)
    assert accounts.set_banner("") == "" and accounts.banner() == ""


def test_inbox_kinds_senders_and_ticked(accounts):
    """The Inbox as a sheet (TODO 136): each message's kind and who it is from; several marked read, unread again, deleted."""
    from portal.web.accounts import message_kind
    boss = accounts.user(accounts.join(accounts.invite("boss", "admin"), "a long password"))
    ann = accounts.user(accounts.join(accounts.invite("ann", "view download order request datasets"), "a long password"))
    accounts.add_request(ann, "processing", {"captures": ["venice_2025-03-04T10-38-05Z HYPSO-2"], "methods": ["dps"], "reason": "x"})
    sid = accounts.add_set(ann, {"name": "mine", "captures": []})
    accounts.share_set(ann, {"id": sid, "user": "boss"})
    mine = {m["text"].split(" ")[0]: m for m in accounts.inbox(ann)}
    assert mine["Your"]["kind"] == "request" and mine["Your"]["sender"] == ""
    theirs = accounts.inbox(boss)
    assert {(m["kind"], m["sender"]) for m in theirs} == {("decide", "ann"), ("share", "ann")}
    assert message_kind("", "#/admin/users") == "account_ask" and message_kind("", "#/captures?mine=3") == "place" and message_kind("", "#/account") == "account"
    ids = [m["id"] for m in theirs]
    accounts.read_messages(boss, ids)
    assert all(m["read"] for m in accounts.inbox(boss))
    accounts.read_messages(boss, ids[:1], unread=True)
    assert [m["read"] for m in accounts.inbox(boss) if m["id"] == ids[0]] == [0]
    accounts.read_messages(boss, [mine["Your"]["id"]])                                   # someone else's: untouched
    assert not next(m for m in accounts.inbox(ann) if m["id"] == mine["Your"]["id"])["read"]
    accounts.delete_messages(boss, ids)
    assert accounts.inbox(boss) == [] and accounts.inbox(ann)


def test_an_order_downloads_only_processed_captures(server, tmp_path):
    """The basket holds captures to download and captures to process: only the processed ones make the order and its key."""
    (tmp_path / "catalog" / "captures.json").write_text(json.dumps({"captures": [{"name": "done_1", "processed": True}, {"name": "raw_1", "processed": False}]}))
    a = server.portal.accounts
    _, _, cookie = call(server, "POST", "/api/join", {"token": a.invite("ann", "view download order"), "password": "a long password"})
    session = cookie.split(";")[0].split("=", 1)[1]
    status, body, _ = call(server, "POST", "/api/orders/place", {"items": ["raw_1"], "kinds": ["L1C"]}, session)
    assert status == 400 and b"nothing to download" in body
    status, body, _ = call(server, "POST", "/api/orders/place", {"items": ["done_1", "raw_1", "unknown_1"], "kinds": ["L1C"]}, session)
    assert status == 200
    with a._db() as db:
        assert json.loads(db.execute("SELECT captures FROM download_keys").fetchone()[0]) == ["done_1"]


def test_slow_corrections_need_their_permission(accounts):
    from portal.web.accounts import methods_for
    assert methods_for(["process"]) == ("ocsmart", "machi", "dps", "srem")                 # SREM: fast, no permission
    assert methods_for(["process", "ac_polymer"]) == ("ocsmart", "machi", "dps", "srem", "polymer") and "acolite" in methods_for(["admin"])
    accounts.invite("old", ["view", "request", "choose_setup"])
    with accounts._db() as db:                                      # an account from before the permissions: the grant is made once
        db.execute("DELETE FROM options WHERE name = 'ac_perms'")
    again = Accounts(accounts.path, accounts.clock)
    assert {"ac_polymer", "ac_acolite"} <= again.permissions("old") and "ac_toybox" not in again.permissions("old")
