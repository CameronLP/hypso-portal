"""Popular captures: downloads (people, last 30 days), ratings (last 30 days) and hearts, counts only."""
import json

from portal.web.accounts import Accounts
from portal.web.popular import Popular, popular_list
from portal.web.ratings import Ratings
from portal.web.usage import Usage
from test_serve import get, server  # noqa: F401  (one capture, venice_1)
from test_usage import Clock


def test_counts_and_order(tmp_path):
    clock = Clock()
    a = Accounts(tmp_path / "a.sqlite", clock)
    for n in ("ann", "bob", "cy"):
        a.invite(n, "view download order request datasets feature")
    ann, bob, cy = a.person("ann"), a.person("bob"), a.person("cy")
    usage, ratings, pop = Usage(a), Ratings(a), Popular(a)
    assert pop.list() == []
    usage.charge_download("ann", "d/xcap/f1.nc", "xcap", 10)
    usage.charge_download("ann", "d/xcap/f2.nc", "xcap", 10)                 # one person, two files: one
    usage.charge_download("bob", "d/xcap/f1.nc", "xcap", 10)
    clock.now -= 40 * 86400
    usage.charge_download("cy", "d/oldcap/f.nc", "oldcap", 10)               # too long ago
    ratings.rate(cy, "oldcap", 5)
    clock.now += 40 * 86400
    ratings.rate(ann, "ycap", 4)
    a.favourites(cy, ["zcap"], True)                                      # a heart: 2
    a.favourites(bob, ["ycap"], True)
    got = {p["capture"]: p for p in pop.list()}
    assert set(got) == {"xcap", "ycap", "zcap"}
    assert got["xcap"] == {"capture": "xcap", "downloads": 2, "ratings": 0, "hearts": 0, "score": 2}
    assert got["ycap"]["score"] == 3 and got["zcap"]["score"] == 2
    assert [p["capture"] for p in pop.list()] == ["ycap", "xcap", "zcap"]       # by score, then name
    assert [p["capture"] for p in pop.list(gone={"ycap"})] == ["xcap", "zcap"]
    assert all("who" not in p and "ann" not in json.dumps(p) for p in pop.list())
    assert [p["capture"] for p in popular_list(tmp_path / "a.sqlite", now=clock.now)] == ["ycap", "xcap", "zcap"]
    assert popular_list(tmp_path / "none.sqlite") == []


def test_through_the_server(server):  # noqa: F811
    status, raw, _ = get(server, "/api/popular")
    assert status == 200 and json.loads(raw) == {"popular": []}
