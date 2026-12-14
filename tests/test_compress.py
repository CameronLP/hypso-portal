"""The server's own files: gzip for text when the browser takes it, an ETag so an unchanged file costs a 304; metered
downloads and ranges as before."""
import gzip
import json
import os

from test_serve import get, server  # noqa: F401


def test_compressed_and_revalidated(server, tmp_path):  # noqa: F811
    big = json.dumps({"captures": [{"name": f"venice_{i}", "satellite": "HYPSO-2"} for i in range(2000)]})
    (tmp_path / "catalog/captures.json").write_text(big)
    status, raw, h = get(server, "/catalog/captures.json", **{"Accept-Encoding": "gzip, deflate"})
    assert status == 200 and h["Content-Encoding"] == "gzip" and gzip.decompress(raw).decode() == big
    assert int(h["Content-Length"]) == len(raw) < len(big) / 5 and h["Vary"] == "Accept-Encoding"
    tag = h["ETag"]
    status, raw, h2 = get(server, "/catalog/captures.json", **{"Accept-Encoding": "gzip", "If-None-Match": tag})
    assert status == 304 and raw == b"" and h2["ETag"] == tag
    status, raw, h3 = get(server, "/catalog/captures.json")                         # no gzip asked: plain, its own tag
    assert status == 200 and raw.decode() == big and "Content-Encoding" not in h3 and h3["ETag"] != tag
    st = (tmp_path / "catalog/captures.json").stat()
    (tmp_path / "catalog/captures.json").write_text(big.replace("venice", "oslo__"))   # changed: a new tag, the new text
    os.utime(tmp_path / "catalog/captures.json", ns=(st.st_atime_ns, st.st_mtime_ns + 10**9))
    status, raw, h4 = get(server, "/catalog/captures.json", **{"Accept-Encoding": "gzip", "If-None-Match": tag})
    assert status == 200 and b"oslo__" in gzip.decompress(raw) and h4["ETag"] != tag
    status, raw, h5 = get(server, "/app.js", **{"Accept-Encoding": "gzip"})
    assert h5["Content-Encoding"] == "gzip" and b"function" in gzip.decompress(raw)
    assert get(server, "/app.js", method="HEAD", **{"Accept-Encoding": "gzip"})[1] == b""


def test_small_pictures_and_downloads_unchanged(server):  # noqa: F811
    status, raw, h = get(server, "/catalog/captures.json", **{"Accept-Encoding": "gzip"})   # small: as it is
    assert raw == b"{}" and "Content-Encoding" not in h and "ETag" in h
    status, raw, h = get(server, "/files/d/venice_1/images/thumb.webp", **{"Accept-Encoding": "gzip"})
    assert status == 200 and raw == b"w" and "Content-Encoding" not in h and h["Cache-Control"] == "max-age=3600"
    status, raw, h = get(server, "/files/d/venice_1/a.L1C.nc", **{"Accept-Encoding": "gzip"})    # a data file: metered, ranges
    assert status == 200 and raw == bytes(range(100)) and "Content-Encoding" not in h and "ETag" not in h and h["Accept-Ranges"] == "bytes"
    status, raw, h = get(server, "/files/d/venice_1/a.L1C.nc", Range="bytes=10-19")
    assert status == 206 and raw == bytes(range(10, 20))


def test_large_api_answers(server):  # noqa: F811
    status, raw, h = get(server, "/reports/available.json", **{"Accept-Encoding": "gzip"})
    body = gzip.decompress(raw) if h.get("Content-Encoding") == "gzip" else raw
    assert status == 200 and json.loads(body) is not None and h["Vary"] == "Accept-Encoding"
