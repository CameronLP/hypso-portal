import json

import pytest

from portal.web.accounts import AccountError, Accounts
from portal.web.own_places import OwnPlaces, covers
from test_serve import get, server  # noqa: F401
from test_usage import Clock

SQUARE = {"type": "Polygon", "coordinates": [[[10, 60], [12, 60], [12, 62], [10, 62], [10, 60]]]}
POINT = {"type": "Point", "coordinates": [11, 61]}


def box(w, s, e, n):
    return {"type": "Polygon", "coordinates": [[[w, s], [e, s], [e, n], [w, n], [w, s]]]}


@pytest.fixture
def places(tmp_path):
    accounts = Accounts(tmp_path / "a.sqlite", Clock())
    for name, role in (("ann", "view download order request datasets feature"), ("bob", "view download order request datasets feature")):
        accounts.invite(name, role)
    return OwnPlaces(accounts)


def test_covers():
    assert covers(SQUARE, POINT) and not covers(SQUARE, {"type": "Point", "coordinates": [13, 61]})
    assert covers(SQUARE, box(11, 61, 11.5, 61.5))                       # inside
    assert covers(SQUARE, box(5, 55, 20, 70))                            # around it
    assert covers(SQUARE, box(11.5, 55, 11.8, 70))                       # across it, no corner inside either
    assert not covers(SQUARE, box(13, 60, 14, 62))
    assert covers({"type": "MultiPolygon", "coordinates": [box(0, 0, 1, 1)["coordinates"], SQUARE["coordinates"]]}, POINT)


def test_add_change_delete_and_limits(places):
    ann, bob = places.accounts.person("ann"), places.accounts.person("bob")
    one = places.add(ann, {"name": " Harbour ", "shape": "point", "geometry": POINT})
    two = places.add(ann, {"name": "Fjord", "shape": "polygon", "geometry": {"type": "Polygon", "coordinates": [[[10, 60], [11, 60], [11, 61]]]}, "colour": "#00AA00", "watch": True})
    got = places.list(ann)
    assert [p["name"] for p in got] == ["Fjord", "Harbour"] and got[0]["geometry"]["coordinates"][0][-1] == [10, 60] and got[0]["colour"] == "#00aa00"
    assert places.list(bob) == []
    places.change(ann, {"id": one, "name": "Port", "note": "where the boat is", "geometry": {"type": "Point", "coordinates": [11.2, 61.1]}})
    assert next(p for p in places.list(ann) if p["id"] == one)["geometry"]["coordinates"] == [11.2, 61.1]
    for bad in ({"id": one, "name": ""}, {"id": one, "colour": "red"}, {"id": two, "geometry": box(170, 0, -170, 1)}, {"id": one, "geometry": {"type": "Point", "coordinates": [200, 0]}}):
        with pytest.raises(AccountError):
            places.change(ann, bad)
    with pytest.raises(AccountError, match="no such place"):
        places.change(bob, {"id": one, "name": "mine now"})
    with pytest.raises(AccountError):
        places.add(ann, {"name": "x", "shape": "polygon", "geometry": {"type": "Polygon", "coordinates": [[[0, 0], [1, 1]]]}})
    with pytest.raises(AccountError, match="at most"):
        places.add_many(ann, [{"name": f"p{i}", "shape": "point", "geometry": POINT} for i in range(199)])
    places.delete(ann, one)
    assert [p["id"] for p in places.list(ann)] == [two]
    places.accounts.remove("ann")                                       # the places go with the account
    with places.accounts._db() as db:
        assert db.execute("SELECT count(*) FROM own_places").fetchone()[0] == 0


def test_a_locked_place_is_not_moved(places):
    ann = places.accounts.person("ann")
    one = places.add(ann, {"name": "Buoy", "shape": "point", "geometry": POINT})
    assert places.list(ann)[0]["locked"] is False
    places.change(ann, {"id": one, "locked": True})
    with pytest.raises(AccountError, match="locked"):
        places.change(ann, {"id": one, "geometry": {"type": "Point", "coordinates": [11.2, 61.1]}})
    places.change(ann, {"id": one, "name": "Buoy 2", "colour": "#112233", "geometry": POINT})      # the same place: fine
    got = places.list(ann)[0]
    assert got["locked"] is True and got["name"] == "Buoy 2" and got["geometry"] == POINT
    places.change(ann, {"id": one, "locked": False, "geometry": {"type": "Point", "coordinates": [11.2, 61.1]}})   # unlocked and moved at once
    assert places.list(ann)[0]["geometry"]["coordinates"] == [11.2, 61.1]


def test_a_database_from_before_the_lock(tmp_path):
    accounts = Accounts(tmp_path / "a.sqlite", Clock())
    accounts.invite("ann", "view")
    with accounts._db() as db:
        db.executescript(OLD_SCHEMA)
    places = OwnPlaces(accounts)
    assert places.add(accounts.person("ann"), {"name": "x", "shape": "point", "geometry": POINT}) and places.list(accounts.person("ann"))[0]["locked"] is False


OLD_SCHEMA = """CREATE TABLE own_places (id INTEGER PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, shape TEXT NOT NULL, geometry TEXT NOT NULL, colour TEXT NOT NULL DEFAULT '#e4572e', note TEXT NOT NULL DEFAULT '',
    watch INTEGER NOT NULL DEFAULT 0, told TEXT NOT NULL DEFAULT '[]', created REAL NOT NULL, changed REAL NOT NULL);"""


def test_watch_tells_once_of_new_captures_seen(places):
    ann, bob = places.accounts.person("ann"), places.accounts.person("bob")
    known = {"old": SQUARE}
    w = places.add(ann, {"name": "Here", "shape": "point", "geometry": POINT, "watch": True}, known)
    places.add(bob, {"name": "Also here", "shape": "box", "geometry": box(10.5, 60.5, 11.5, 61.5)}, known)        # not watched
    nothing = lambda user: set()  # noqa: E731
    assert places.watch(known, nothing) == 0                            # known when it was made
    fps = {"old": SQUARE, "new1": SQUARE, "new2": SQUARE, "far": box(30, 0, 31, 1), "secret": SQUARE}
    assert places.watch(fps, lambda user: {"secret"}) == 1 and places.watch(fps, lambda user: {"secret"}) == 0
    inbox = places.accounts.inbox(ann)
    assert len(inbox) == 1 and inbox[0]["text"] == "2 new captures over your pin Here" and inbox[0]["link"] == f"#/captures?mine={w}"
    assert places.accounts.inbox(bob) == []
    places.change(ann, {"id": w, "geometry": {"type": "Point", "coordinates": [30.5, 0.5]}}, fps)     # moved: what is there now is known
    assert places.watch(fps, nothing) == 0
    assert places.watch({**fps, "later": box(30, 0, 31, 1)}, nothing) == 1 and places.accounts.inbox(ann)[0]["link"] == "#/captures/later"


def test_through_the_server(server, tmp_path):  # noqa: F811
    import http.client
    people = Accounts(tmp_path / "accounts.sqlite")
    cookie = "session=" + people.join(people.invite("ann", "view download order request datasets feature"), "a long password")

    def post(action, data, **headers):
        c = http.client.HTTPConnection("127.0.0.1", server)
        c.request("POST", "/api/" + action, json.dumps(data), {"Origin": f"http://127.0.0.1:{server}", "Host": f"127.0.0.1:{server}", "Content-Type": "application/json", **headers})
        r = c.getresponse()
        return r.status, json.loads(r.read())

    assert post("places/add", {"name": "x", "shape": "point", "geometry": POINT})[0] == 401
    status, body = post("places/add", {"name": "Harbour", "shape": "point", "geometry": POINT}, Cookie=cookie)
    assert status == 200 and isinstance(body["id"], int)
    status, body = post("places/add", {"places": [{"name": "A", "shape": "box", "geometry": box(0, 0, 1, 1)}, {"name": "B", "shape": "point", "geometry": POINT}]}, Cookie=cookie)
    assert status == 200 and len(body["id"]) == 2
    assert post("places/change", {"id": body["id"][0], "watch": True}, Cookie=cookie)[0] == 200
    assert post("places/delete", {"id": 9999}, Cookie=cookie)[0] == 400
    status, raw, _ = get(server, "/api/places", Cookie=cookie)
    assert status == 200 and [p["name"] for p in json.loads(raw)["places"]] == ["A", "B", "Harbour"]
    assert get(server, "/api/places")[0] == 401
