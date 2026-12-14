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


def test_the_target_folder_where_it_is_not_the_name(tmp_path):
    from portal.common.previews import _folder, target_dir
    base = "http://server:8009/"
    found = [SimpleNamespace(name="airglow_minusZ_2026-12-06T16-20-50Z", url=base + "airglow/airglow_minusZ_2026-12-06T16-20-50Z/"),
             SimpleNamespace(name="venice_2026-01-10T10-00-00Z", url=base + "venice/venice_2026-01-10T10-00-00Z/")]
    assert update(tmp_path, {"HYPSO-2": "u"}, lambda url, satellite: found) == []
    dirs = json.loads((tmp_path / "server_captures.json").read_text())["dirs"]
    assert dirs == {"HYPSO-2": {"airglow_minusZ_2026-12-06T16-20-50Z": "airglow"}}           # only where it differs
    assert target_dir(tmp_path, "HYPSO-2", "airglow_minusZ_2026-12-06T16-20-50Z") == "airglow"
    assert target_dir(tmp_path, "HYPSO-2", "venice_2026-01-10T10-00-00Z") == "venice"
    assert _folder("HYPSO-2", "airglow_minusZ_2026-12-06T16-20-50Z", tmp_path).endswith("/airglow/airglow_minusZ_2026-12-06T16-20-50Z/")
