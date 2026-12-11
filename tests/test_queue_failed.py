"""Failed captures processed again (POST queue/again): one new request per request they were last in, with its setup."""
from types import SimpleNamespace

import pytest

from portal.web import serve
from portal.web.accounts import AccountError


class FakeH:
    def __init__(self, requests):
        self.made = []
        self.accounts = SimpleNamespace(requests=lambda: requests, default_setup=lambda: "standard")
        self.runs = SimpleNamespace(capture_folder=lambda n: __import__("pathlib").Path("/nowhere") / n)

    def process_directly(self, user, data):
        self.made.append(data["data"])
        return {"id": 100 + len(self.made), "started": data["mode"]}

    def send_json(self, x, status=200):
        return x


def test_again_grouped_by_their_last_request(monkeypatch):
    reqs = [{"id": 1, "kind": "processing", "created": 1, "data": {"captures": ["a_2025-01-01T00-00-00Z HYPSO-2"], "methods": ["dps"], "reason": "old"}},
            {"id": 2, "kind": "processing", "created": 2, "data": {"captures": ["a_2025-01-01T00-00-00Z HYPSO-2", "b_2025-01-01T00-00-00Z HYPSO-1"],
                                                                     "methods": ["ocsmart"], "mask": True, "reason": "newer"}}]
    monkeypatch.setattr(serve.failures, "_satellite", lambda folder, record: "HYPSO-2")
    h = FakeH(reqs)
    out = serve.act_queue_again(h, {"captures": ["a_2025-01-01T00-00-00Z", "b_2025-01-01T00-00-00Z", "c_2025-01-01T00-00-00Z"]}, {"permissions": ["queue"]})
    assert [m["from"] for m in out["made"]] == [2, None]
    two, none = h.made
    assert two["captures"] == ["a_2025-01-01T00-00-00Z HYPSO-2", "b_2025-01-01T00-00-00Z HYPSO-1"] and two["methods"] == ["ocsmart"] and two["mask"] is True
    assert "request 2" in two["reason"]
    assert none == {"profile": "standard", "captures": ["c_2025-01-01T00-00-00Z HYPSO-2"], "reason": "Again, failed captures"}


def test_again_needs_the_queue_permission():
    with pytest.raises(AccountError):
        serve.act_queue_again(FakeH([]), {"captures": ["a_2025-01-01T00-00-00Z"]}, {"permissions": []})


def test_failed_list_leaves_follow_on_steps_out_of_the_verdict(monkeypatch):
    rows = [{"capture": "a_2025-01-01T00-00-00Z", "profile": "", "step": "l2a.polymer", "status": "failed", "time": "2026-12-10 10:00:00", "note": "x", "why": "Not for HYPSO-1 yet.", "again": False},
            {"capture": "a_2025-01-01T00-00-00Z", "profile": "", "step": "images", "status": "failed", "time": "2026-12-10 10:00:01", "note": "no L1C"},
            {"capture": "b_2025-01-01T00-00-00Z", "profile": "", "step": "fetch", "status": "failed", "time": "2026-12-10 09:00:00", "note": "y", "why": "No L1A yet.", "again": True}]
    monkeypatch.setattr(serve.logs, "steps", lambda root: rows)
    h = FakeH([])
    h.root, h.user = None, lambda: {"permissions": ["queue"]}
    out = {c["capture"]: c for c in serve.api_queue_failed(h)["captures"]}
    a = out["a_2025-01-01T00-00-00Z"]
    assert a["again"] is False and [x.get("follows", False) for x in a["steps"]] == [False, True]
    assert out["b_2025-01-01T00-00-00Z"]["again"] is True


def test_failed_list_asks_the_capture_server(monkeypatch):
    url = "http://server/a/a_2026-01-01T00-00-00Z-l1a.nc"
    rows = [{"capture": "a_2026-01-01T00-00-00Z", "profile": "", "step": "fetch", "status": "failed", "time": "2026-12-10 09:00:00",
             "note": f"FileNotFoundError: no L1A on the server: {url}", "why": "No L1A yet.", "again": True}]
    monkeypatch.setattr(serve.logs, "steps", lambda root: rows)
    h = FakeH([])
    h.root, h.user = None, lambda: {"permissions": ["queue"]}
    monkeypatch.setattr(serve, "_server_has", lambda urls: {url: False})
    (c,) = serve.api_queue_failed(h)["captures"]
    assert c["again"] is False and "still has no L1A" in c["server"] and "check" not in c
    monkeypatch.setattr(serve, "_server_has", lambda urls: {url: True})
    (c,) = serve.api_queue_failed(h)["captures"]
    assert c["again"] is True and "has the L1A now" in c["server"]


def test_again_with_its_own_georeferencing(monkeypatch):
    """A retry may set the georeferencing for all its captures, auto too (kept: the library default may change); none keeps the request's own."""
    reqs = [{"id": 3, "kind": "processing", "created": 1, "data": {"captures": ["a_2025-01-01T00-00-00Z HYPSO-2"], "methods": ["dps"],
                                                                     "georeferencing": "direct", "reason": "old"}}]
    monkeypatch.setattr(serve.failures, "_satellite", lambda folder, record: "HYPSO-2")
    names = {"captures": ["a_2025-01-01T00-00-00Z", "c_2025-01-01T00-00-00Z"]}
    h = FakeH(reqs)
    serve.act_queue_again(h, names, {"permissions": ["queue"]})
    assert h.made[0]["georeferencing"] == "direct" and "georeferencing" not in h.made[1]
    h = FakeH(reqs)
    serve.act_queue_again(h, {**names, "georeferencing": "indirect"}, {"permissions": ["queue"]})
    assert [m["georeferencing"] for m in h.made] == ["indirect", "indirect"]
    h = FakeH(reqs)
    serve.act_queue_again(h, {**names, "georeferencing": "auto"}, {"permissions": ["queue"]})
    assert [m["georeferencing"] for m in h.made] == ["auto", "auto"]
    with pytest.raises(AccountError, match="georeferencing"):
        serve.act_queue_again(FakeH(reqs), {**names, "georeferencing": "gcp"}, {"permissions": ["queue"]})
