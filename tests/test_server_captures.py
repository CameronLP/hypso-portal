import json
from types import SimpleNamespace

from portal.build.server_captures import update


def test_a_server_that_fails_keeps_its_list(tmp_path):
    listing = {"u1": ["b", "a", "a"], "u2": ["c"]}

    def crawl(url, satellite):
        if isinstance(listing[url], Exception):
            raise listing[url]
        return [SimpleNamespace(name=n) for n in listing[url]]
    servers = {"HYPSO-1": "u1", "HYPSO-2": "u2"}
    assert update(tmp_path, servers, crawl) == []
    listing.update(u1=OSError("down"), u2=["c", "d"])
    assert update(tmp_path, servers, crawl) == ["HYPSO-1"]
    assert json.loads((tmp_path / "server_captures.json").read_text())["captures"] == {"HYPSO-1": ["a", "b"], "HYPSO-2": ["c", "d"]}
