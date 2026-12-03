import json

import pytest

from portal.web.accounts import AccountError, Accounts
from portal.web.ratings import Ratings
from test_serve import get, server  # noqa: F401  (one capture, venice_1)
from test_usage import Clock


@pytest.fixture
def ratings(tmp_path):
    accounts = Accounts(tmp_path / "a.sqlite", Clock())
    for name in ("ann", "bob", "cy"):
        accounts.invite(name, "viewer")
    return Ratings(accounts)


def test_ratings_are_shared_and_averaged(ratings):
    ann, bob, cy = (ratings.accounts.person(n) for n in ("ann", "bob", "cy"))
    known = {"a", "b"}
    ratings.rate(ann, "a", 5, " lovely, no clouds ", known)
    ratings.rate(bob, "a", 2, "", known)
    ratings.rate(bob, "a", 3, "striping", known)                       # changed, not a second rating
    ratings.rate(cy, "b", 1, "", known)
    assert ratings.summary() == {"a": [4.0, 2], "b": [1.0, 1]} and ratings.summary(gone={"b"}) == {"a": [4.0, 2]}
    one = ratings.of("a", ann)
    assert one["average"] == 4.0 and one["count"] == 2 and one["mine"] == {"stars": 5, "note": "lovely, no clouds"} and one["stars"]["3"] == 1
    assert {n["note"] for n in one["notes"]} == {"lovely, no clouds", "striping"} and all("user" not in n for n in one["notes"])
    assert ratings.of("a", None)["mine"] is None and ratings.mine(bob) == {"a": 3}
    ratings.rate(ann, "a", 0, "", known)                               # taken back
    assert ratings.summary()["a"] == [3.0, 1]
    for bad in ((ann, "zzz", 3), (ann, "a", 6), (ann, "a", True), (ann, "a", "4")):
        with pytest.raises(AccountError):
            ratings.rate(*bad, "", known)


def test_favourites_are_a_private_dataset(ratings):
    a = ratings.accounts
    ann, bob = a.person("ann"), a.person("bob")                         # viewers: they may not make other datasets
    assert a.favourites(ann, ["cap_a"], False) is None                  # nothing made by taking off
    one = a.favourites(ann, ["cap_a", "cap_b", "cap_a"], True)
    assert a.favourites(ann, ["cap_c"], True) == one                    # the same dataset again
    s = next(x for x in a.sets(ann) if x["id"] == one)
    assert s["name"] == "Favourites" and s["mine"] and not s["everyone"] and s["captures"] == ["cap_a", "cap_b", "cap_c"]
    assert all(x["id"] != one for x in a.sets(bob)) and all(x["id"] != one for x in a.sets(None))
    a.favourites(ann, ["cap_a"], False)
    assert next(x for x in a.sets(ann) if x["id"] == one)["captures"] == ["cap_b", "cap_c"]
    with pytest.raises(AccountError):
        a.favourites(ann, "cap_a", True)
    with pytest.raises(AccountError):                                   # kept: not deleted, not renamed
        a.delete_set(ann, one)
    with pytest.raises(AccountError):
        a.change_set(ann, {"id": one, "name": "Old ones"})
    a.change_set(ann, {"id": one, "name": "Favourites", "description": "mine"})
    assert next(x for x in a.sets(ann) if x["id"] == one)["favourites"]
    ratings.rate(ann, "b", 4, "", {"b"})
    assert ratings.my_data(ann) == {"ratings": [{"capture": "b", "stars": 4, "note": "", "time": Clock.now}]}
    a.remove("ann")                                                     # ratings and the dataset go with the account
    assert ratings.summary() == {} and all(x["id"] != one for x in a.sets(None))


def test_through_the_server(server, tmp_path):  # noqa: F811
    import http.client
    people = Accounts(tmp_path / "accounts.sqlite")
    cookie = "session=" + people.join(people.invite("ann", "viewer"), "a long password")
    (tmp_path / "catalog" / "captures.json").write_text(json.dumps({"captures": [{"name": "venice_1", "datasets": [{"dataset": "d"}]}]}))

    def post(action, data, **headers):
        c = http.client.HTTPConnection("127.0.0.1", server)
        c.request("POST", "/api/" + action, json.dumps(data), {"Origin": f"http://127.0.0.1:{server}", "Host": f"127.0.0.1:{server}", "Content-Type": "application/json", **headers})
        r = c.getresponse()
        return r.status, json.loads(r.read())

    assert post("ratings/set", {"capture": "venice_1", "stars": 4})[0] == 401
    status, body = post("ratings/set", {"capture": "venice_1", "stars": 4, "note": "fine"}, Cookie=cookie)
    assert status == 200 and body["average"] == 4 and body["mine"]["note"] == "fine"
    assert post("ratings/set", {"capture": "nowhere_1", "stars": 4}, Cookie=cookie)[0] == 400
    status, body = post("favourites/set", {"captures": ["venice_1", "nowhere_1"], "on": True}, Cookie=cookie)
    assert status == 200 and isinstance(body["id"], int)
    status, raw, _ = get(server, "/api/ratings")                                       # visitors see the averages
    assert status == 200 and json.loads(raw) == {"ratings": {"venice_1": [4.0, 1]}, "mine": {}}
    status, raw, _ = get(server, "/api/ratings", Cookie=cookie)
    assert json.loads(raw)["mine"] == {"venice_1": 4}
    status, raw, _ = get(server, "/api/sets", Cookie=cookie)
    assert [x["captures"] for x in json.loads(raw) if x["name"] == "Favourites"] == [["venice_1"]]     # unknown ones left out
    status, raw, _ = get(server, "/api/ratings/venice_1")
    assert status == 200 and json.loads(raw)["notes"][0]["note"] == "fine" and json.loads(raw)["mine"] is None
    assert get(server, "/api/ratings/nowhere_1")[0] == 404
    status, raw, _ = get(server, "/api/my_data", Cookie=cookie)
    assert json.loads(raw)["ratings"][0]["stars"] == 4
