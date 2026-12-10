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
