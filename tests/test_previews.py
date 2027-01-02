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


def _png(w, h):
    import io
    from PIL import Image
    out = io.BytesIO()
    Image.new("RGB", (w, h), (20, 60, 120)).save(out, "PNG")
    return out.getvalue()


def test_camera_picture_fetched_once_and_shrunk(tmp_path):
    from PIL import Image
    asked, png = [], _png(3840, 2748)
    def get(url, most):
        asked.append(url)
        return png
    name = "adelaide_2026-12-03T01-02-07Z"
    p = preview(tmp_path, "HYPSO-2", name, "camera", lambda s, n: True, get)
    assert len(asked) == 1 and asked[0].endswith(f"/adelaide/{name}/processing-temp/rgb-camera-image-debayered.png")
    assert p.name == f"{name}-camera.jpg" and p.read_bytes()[:2] == b"\xff\xd8"
    with Image.open(p) as im:
        assert im.size == (1600, 1145)                     # long side 1600, aspect kept (2748 / 3840 * 1600 = 1145)
    assert preview(tmp_path, "HYPSO-2", name, "camera", lambda s, n: True, get) == p and len(asked) == 1
    assert (tmp_path / "server_previews" / "HYPSO-2" / f"{name}.png").exists() is False   # the camera's does not stand for the capture's picture


def test_camera_picture_missing_is_asked_again_a_day_later(tmp_path):
    import os, time
    asked = []
    def get(url, most):
        asked.append(url)
        raise OSError("404")
    name = "a_2026-01-01T00-00-00Z"
    assert preview(tmp_path, "HYPSO-2", name, "camera", lambda s, n: True, get) is None
    assert preview(tmp_path, "HYPSO-2", name, "camera", lambda s, n: True, get) is None and len(asked) == 1
    marker = tmp_path / "server_previews" / "HYPSO-2" / f"{name}-camera.jpg.missing"
    old = time.time() - 2 * 86400
    os.utime(marker, (old, old))
    assert preview(tmp_path, "HYPSO-2", name, "camera", lambda s, n: True, get) is None and len(asked) == 2


def test_camera_picture_not_a_png_is_refused(tmp_path):
    assert preview(tmp_path, "HYPSO-2", "b_2026-01-01T00-00-00Z", "camera", lambda s, n: True, lambda u, m: b"<html>404</html>") is None
    assert preview(tmp_path, "HYPSO-2", "c_2026-01-01T00-00-00Z", "camera", lambda s, n: True, lambda u, m: b"\x89PNG but broken") is None
