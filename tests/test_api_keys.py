"""API keys (docs/API_KEYS.md) and the API for scripts, version 1 (docs/API.md)."""
import http.client
import json
import sqlite3
import threading

import pytest

from portal.web.accounts import AccountError, Accounts, main
from portal.web.serve import make_server


class Clock:
    now = 1000.0

    def __call__(self):
        return self.now


@pytest.fixture
def accounts(tmp_path):
    return Accounts(tmp_path / "a.sqlite", Clock())


def test_a_key_stands_for_its_account(accounts):
    key, info = accounts.key_account("bot", ["view", "download"], "laptop", by="admin")
    assert key.startswith(f"hyp_{info['id']}_") and info["state"] == "valid" and info["user"] == "bot" and info["label"] == "laptop"
    user = accounts.api_user(key, "1.2.3.4")
    assert user["name"] == "bot" and user["permissions"] == ["view", "download"] and user["api_only"] and user["key"] == info["id"]
    assert not accounts.needs_email(user)                                   # no e-mail asked of a key-only account
    with sqlite3.connect(accounts.path) as db:                              # only the hash is kept
        assert key not in json.dumps(db.execute("SELECT * FROM api_keys").fetchall()) and key.split("_", 2)[2] not in json.dumps(db.execute("SELECT * FROM api_keys").fetchall())
    for wrong in (key[:-1] + ("A" if key[-1] != "A" else "B"), "hyp_000000000000_" + "x" * 43, "nonsense", ""):
        assert accounts.api_user(wrong, "1.2.3.4") is None
    with pytest.raises(AccountError):
        accounts.key_account("bot", ["view"])                               # exists
    with pytest.raises(AccountError):
        accounts.key_account("boss", ["admin"])                             # admins have passwords


def test_expiry_revoking_rotation(accounts):
    key, info = accounts.key_account("bot", ["view"], days=10)
    assert info["expires"] == 1000 + 10 * 86400
    new, new_info = accounts.rotate_key(info["id"], by="admin", overlap_days=2)
    assert accounts.api_user(key) and accounts.api_user(new)                # both work during the overlap
    accounts.clock.now += 3 * 86400
    assert accounts.api_user(key) is None and accounts.api_user(new)["name"] == "bot"
    session = accounts.key_login(new)
    assert accounts.user(session)["name"] == "bot"
    accounts.revoke_key(new_info["id"], by="admin")
    assert accounts.api_user(new) is None and accounts.user(session) is None   # its website session ends with it
    assert {k["id"]: k["state"] for k in accounts.api_keys()} == {info["id"]: "expired", new_info["id"]: "revoked"}
    forever, _ = accounts.make_key("bot", days=0)
    accounts.clock.now += 3000 * 86400
    accounts.manage({"name": "root", "role": "admin", "id": 0}, "expiry", {"name": "bot", "expires": None})
    assert accounts.api_user(forever)["name"] == "bot"
    accounts.change("bot", enabled=0)
    assert accounts.api_user(forever) is None                               # a disabled account's keys do nothing


def test_switched_off_and_guessing(accounts):
    key, _ = accounts.key_account("bot", ["view"])
    accounts.manage({"name": "root", "role": "admin", "id": 0}, "options", {"api_keys": 0})
    assert accounts.api_user(key) is None
    accounts.manage({"name": "root", "role": "admin", "id": 0}, "options", {"api_keys": 1})
    for _ in range(31):
        accounts.api_user("hyp_000000000000_" + "x" * 43, "9.9.9.9")
    with pytest.raises(AccountError):
        accounts.api_user(key, "9.9.9.9")                                  # paused for that address
    assert accounts.api_user(key, "8.8.8.8")["name"] == "bot"


def test_admin_manages_keys(accounts):
    admin = {"name": "root", "role": "admin", "id": 0}
    accounts.invite("ann", ["view", "download"])
    out = accounts.manage(admin, "key_add", {"name": "ann", "label": "script", "days": 30})
    assert out["key"].startswith("hyp_") and out["info"]["user"] == "ann" and not out["info"]["api_only"]
    made = accounts.manage(admin, "key_account", {"name": "station", "permissions": ["view", "download", "order"], "label": "ship"})
    assert made["info"]["api_only"] and accounts.api_user(made["key"])["permissions"] == ["view", "download", "order"]
    rotated = accounts.manage(admin, "key_rotate", {"id": made["info"]["id"]})
    accounts.manage(admin, "key_revoke", {"id": rotated["info"]["id"]})
    assert [k["state"] for k in accounts.api_keys("station")] == ["revoked", "valid"]
    with pytest.raises(AccountError):
        accounts.manage({"name": "ann", "role": "user", "id": 1}, "key_add", {"name": "ann"})
    with pytest.raises(AccountError):
        accounts.manage(admin, "key_add", {"name": "nobody"})
    assert {a["action"] for a in accounts.audit()} >= {"key_add", "key_account", "key_rotate", "key_revoke"}
    assert {u["name"]: (u["api_only"], u["keys"]) for u in accounts.users()} == {"ann": (0, 1), "station": (1, 1)}
    accounts.remove("station")
    assert accounts.api_keys("station") == []


def test_command_line(tmp_path, capsys):
    db = str(tmp_path / "a.sqlite")
    assert main(["--accounts", db, "key-account", "bot", "--permissions", "view", "download", "--label", "pc"]) == 0
    key = capsys.readouterr().out.split()[-1]
    assert main(["--accounts", db, "keys"]) == 0 and "bot" in capsys.readouterr().out
    key_id = key.split("_")[1]
    assert main(["--accounts", db, "rotate-key", key_id, "--overlap", "0"]) == 0 and capsys.readouterr().out.split()[-1].startswith("hyp_")
    assert main(["--accounts", db, "revoke-key", key_id]) == 0
    assert main(["--accounts", db, "key", "nobody"]) == 1


# ---- over HTTP
CAPTURES = [{"name": "venice_2026-12-01T10-00-00Z", "satellite": "HYPSO-2", "target": "venice", "time": "2026-12-01T10:00:00Z", "lon": 12.5, "lat": 45.4,
             "cloud": 0.1, "land": 0.3, "level": "L2B", "processed": True, "georeferencing": "direct", "map_corners": [[12, 46], [13, 46], [13, 45], [12, 45]],
             "datasets": [{"dataset": "open", "folder": "/secret/place", "matchups": 1}, {"dataset": "hush", "folder": "/secret/place", "matchups": 0}, {"dataset": "_library", "folder": "/secret/place", "matchups": 0}],
             "products": [{"folder": "/secret/place", "file": "a.L2A.RRS.ocsmart.nc", "level": "L2A", "grp": "RRS", "method": "ocsmart", "label": "direct", "release_label": "v31", "size": 100, "sha256": "ab", "role": "data"},
                          {"folder": "/secret/place", "file": "images/thumb.webp", "level": None, "grp": None, "method": None, "label": None, "release_label": None, "size": 1, "sha256": "cd", "role": "overview"}]},
            {"name": "erie_2026-11-02T16-00-00Z", "satellite": "HYPSO-1", "target": "erie", "time": "2026-11-02T16:00:00Z", "lon": -81, "lat": 42, "cloud": 0.8, "land": 0.1,
             "level": "L1A", "processed": False, "georeferencing": "direct", "map_corners": [], "datasets": [{"dataset": "open", "folder": "/x", "matchups": 0}], "products": []}]


@pytest.fixture
def server(tmp_path, request):
    folder = tmp_path / "lib" / "venice_2026-12-01T10-00-00Z"
    (folder / "images").mkdir(parents=True)
    (folder / "a.L2A.RRS.ocsmart.nc").write_bytes(bytes(range(100)))
    (folder / "images" / "thumb.webp").write_bytes(b"w")
    catalog = tmp_path / "catalog"
    catalog.mkdir()
    (catalog / "captures.json").write_text(json.dumps({"built": "x", "captures": CAPTURES}))
    (catalog / "datasets.json").write_text(json.dumps({"built": "x", "datasets": [{"name": "open", "title": "Open", "captures": 2}, {"name": "hush", "title": "Hush", "captures": 1}]}))
    db = sqlite3.connect(catalog / "catalog.sqlite")
    db.executescript("CREATE TABLE products (folder TEXT, file TEXT); CREATE TABLE dataset_captures (dataset TEXT, capture TEXT, folder TEXT);")
    for name in ("a.L2A.RRS.ocsmart.nc", "images/thumb.webp"):
        db.execute("INSERT INTO products VALUES (?, ?)", (str(folder), name))
    db.execute("INSERT INTO dataset_captures VALUES ('open', 'venice_2026-12-01T10-00-00Z', ?)", (str(folder),))
    db.commit()
    db.close()
    (tmp_path / "reports").mkdir()
    (tmp_path / "reports" / "provenance.json").write_text(json.dumps({"captures": {"venice_2026-12-01T10-00-00Z": {"values": {"release": ["OC-SMART 2026.11"], "processed": ["2026-12-06"], "ocsmart": ["git (848b5fc2)"]}}}}))
    s = make_server(catalog, port=0, reports=tmp_path / "reports", accounts=tmp_path / "a.sqlite", require_login=getattr(request, "param", False))
    s.portal.accounts.manage({"name": "root", "role": "admin", "id": 0}, "dataset_shown", {"dataset": "hush", "shown": False})
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield s
    s.shutdown()


def get(server, path, key=None, method="GET", **headers):
    c = http.client.HTTPConnection("127.0.0.1", server.server_address[1])
    c.request(method, path, headers={**({"Authorization": f"Bearer {key}"} if key else {}), **headers})
    r = c.getresponse()
    body = r.read()
    return r.status, (json.loads(body) if r.getheader("Content-Type", "").startswith("application/json") else body), r.headers


def test_search_and_one_capture(server):
    key, _ = server.portal.accounts.key_account("bot", ["view", "download"])
    status, page, _ = get(server, "/api/v1/captures", key)
    assert status == 200 and page["total"] == 2 and [c["name"] for c in page["captures"]] == ["venice_2026-12-01T10-00-00Z", "erie_2026-11-02T16-00-00Z"]
    assert page["captures"][0]["datasets"] == ["open"] and page["captures"][0]["products"] == ["L2A.RRS.ocsmart"]   # the hidden dataset left out
    for query, names in (("start=2026-11-15", ["venice"]), ("end=2026-11-02", ["erie"]), ("bbox=12.5,45.5,14,47", ["venice"]), ("bbox=170,40,-80,43", ["erie"]),
                         ("satellite=HYPSO-1", ["erie"]), ("max_cloud=0.5", ["venice"]), ("method=ocsmart&product=RRS", ["venice"]), ("processed=false", ["erie"]),
                         ("dataset=hush", []), ("q=eri", ["erie"]), ("sort=time", ["erie", "venice"]), ("level=L2A&release=v31", ["venice"]), ("ac_release=oc-smart%202026.11", ["venice"]), ("ac_release=POLYMER", []),
                         ("processed_from=2026-12-01&processed_to=2026-12-06", ["venice"]), ("processed_from=2026-12-07", [])):
        assert [c["target"] for c in get(server, "/api/v1/captures?" + query, key)[1]["captures"]] == names, query
    first = get(server, "/api/v1/captures?limit=1", key)[1]
    assert first["next"] and get(server, first["next"], key)[1]["captures"][0]["target"] == "erie"
    for bad in ("limit=0", "bbox=1,2", "max_cloud=2", "sort=size", "processed=maybe", "start=yesterday"):
        assert get(server, "/api/v1/captures?" + bad, key)[0] == 400, bad
    status, one, _ = get(server, "/api/v1/captures/venice_2026-12-01T10-00-00Z", key)
    assert status == 200 and "/secret" not in json.dumps(one) and one["datasets"] == [{"dataset": "open", "matchups": 1}]
    nc = one["products"][0]
    assert nc["url"] == "/files/2026/2026_12/venice_2026-12-01T10-00-00Z/a.L2A.RRS.ocsmart.nc" and nc["downloadable"] and one["pictures"] == {"thumb": "/files/2026/2026_12/venice_2026-12-01T10-00-00Z/images/thumb.webp"}
    status, body, _ = get(server, nc["url"], key)
    assert status == 200 and body == bytes(range(100))
    assert one["processing"]["release"] == ["OC-SMART 2026.11"]
    assert get(server, "/api/v1/captures/nothing", key)[0] == 404
    assert [d["name"] for d in get(server, "/api/v1/datasets", key)[1]["datasets"]] == ["open"]
    me = get(server, "/api/v1/me", key)[1]
    assert me["user"] == "bot" and me["by"] == "API key" and len(me["keys"]) == 1 and "hash" not in me["keys"][0]
    assert get(server, "/api/v1/openapi.json")[1]["openapi"].startswith("3.")
    assert get(server, "/api/v1/nothing")[0] == 404


def test_keys_over_http(server):
    viewer, _ = server.portal.accounts.key_account("looker", ["view"])
    assert get(server, "/files/2026/2026_12/venice_2026-12-01T10-00-00Z/a.L2A.RRS.ocsmart.nc", viewer)[0] == 403        # may view, not download
    assert get(server, "/api/v1/captures/venice_2026-12-01T10-00-00Z", viewer)[1]["products"][0]["downloadable"] is False
    status, body, headers = get(server, "/api/v1/me", "hyp_000000000000_" + "x" * 43)
    assert status == 401 and "Bearer" in headers["WWW-Authenticate"]
    assert get(server, "/files/2026/2026_12/venice_2026-12-01T10-00-00Z/images/thumb.webp", "wrong")[0] == 401           # a wrong key is said, not ignored
    assert get(server, "/api/me", viewer)[1]["user"]["name"] == "looker"                                                 # the site's API too
    assert get(server, "/api/v1/me", None, X_API_Key=viewer)[0] == 200


def test_signing_in_on_the_website_with_a_key(server):
    key, _ = server.portal.accounts.key_account("bot", ["view"])
    port = server.server_address[1]
    c = http.client.HTTPConnection("127.0.0.1", port)
    c.request("POST", "/api/login/key", json.dumps({"key": key}), {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{port}"})
    r = c.getresponse()
    r.read()
    assert r.status == 200 and "HttpOnly" in r.getheader("Set-Cookie")
    session = r.getheader("Set-Cookie").split(";")[0].split("=", 1)[1]
    assert get(server, "/api/me", Cookie=f"session={session}")[1]["user"]["api_only"] is True


@pytest.mark.parametrize("server", [True], indirect=True)
def test_a_portal_that_needs_signing_in(server):
    assert get(server, "/api/v1/captures")[0] == 401 and get(server, "/catalog/captures.json")[0] == 401
    key, _ = server.portal.accounts.key_account("bot", ["view"])
    assert get(server, "/api/v1/captures", key)[0] == 200 and get(server, "/catalog/captures.json", key)[0] == 200


def test_a_key_only_account_gets_a_password_later(accounts):
    key, _ = accounts.key_account("bot", ["view"])
    token = accounts.invite("bot")                                          # Reset: the same account keeps its permissions
    session = accounts.join(token, "a long password")
    assert accounts.user(session)["api_only"] is False and accounts.login("bot", "a long password")
    assert accounts.api_user(key)["name"] == "bot"                          # its keys still work


def test_the_python_client(server, tmp_path):
    import hashlib
    import sys
    sys.path.insert(0, str(__import__("pathlib").Path(__file__).parents[1] / "clients"))
    from hypso_api import Portal, PortalError
    key, _ = server.portal.accounts.key_account("bot", ["view", "download"])
    p = Portal(f"http://127.0.0.1:{server.server_address[1]}", key)
    assert p.me()["user"] == "bot" and [c["target"] for c in p.search(limit=1)] == ["venice", "erie"]
    product = dict(p.capture("venice_2026-12-01T10-00-00Z")["products"][0], sha256=hashlib.sha256(bytes(range(100))).hexdigest())
    (tmp_path / "out").mkdir()
    (tmp_path / "out" / "a.L2A.RRS.ocsmart.nc.part").write_bytes(bytes(range(40)))     # a download that broke off
    assert p.download(product, tmp_path / "out").read_bytes() == bytes(range(100))
    with pytest.raises(PortalError):
        Portal(p.url, "hyp_000000000000_" + "x" * 43).me()
