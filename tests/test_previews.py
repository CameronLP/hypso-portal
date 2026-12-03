import json

from portal.common.previews import preview


def test_preview_fetches_once_and_keeps(tmp_path):
    asked = []
    def get(url, most):
        asked.append(url)
        return b"\x89PNG fake" if url.endswith(".png") else json.dumps({"target_latitude": 59.8, "target_longitude": 9.4, "secret": 1}).encode()
    known = lambda sat, name: (sat, name) == ("HYPSO-2", "flesberg_2025-06-30T11-21-00Z")
    p = preview(tmp_path, "HYPSO-2", "flesberg_2025-06-30T11-21-00Z", "picture", known, get)
    assert p.read_bytes().startswith(b"\x89PNG") and asked[0].endswith("/flesberg/flesberg_2025-06-30T11-21-00Z/flesberg_2025-06-30T11-21-00Z.png")
    assert preview(tmp_path, "HYPSO-2", "flesberg_2025-06-30T11-21-00Z", "picture", known, get) == p and len(asked) == 1
    m = json.loads(preview(tmp_path, "HYPSO-2", "flesberg_2025-06-30T11-21-00Z", "meta", known, get).read_text())
    assert m["target_latitude"] == 59.8 and "secret" not in m


def test_preview_refuses_unknown_and_remembers_failures(tmp_path):
    asked = []
    def get(url, most):
        asked.append(url)
        raise OSError("404")
    known = lambda sat, name: True
    assert preview(tmp_path, "HYPSO-2", "../etc", "picture", known, get) is None
    assert preview(tmp_path, "HYPSO-9", "x_2025", "picture", known, get) is None
    assert preview(tmp_path, "HYPSO-2", "a_2025-01-01T00-00-00Z", "picture", lambda s, n: False, get) is None and not asked
    assert preview(tmp_path, "HYPSO-2", "a_2025-01-01T00-00-00Z", "picture", known, get) is None
    assert preview(tmp_path, "HYPSO-2", "a_2025-01-01T00-00-00Z", "picture", known, get) is None and len(asked) == 1
