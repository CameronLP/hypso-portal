"""Caddy in front (re-architecture step 5): the server checks, Caddy sends the file (X-Accel-Redirect); the Caddyfile."""
import socket
import sqlite3
import subprocess
import threading
import time
from pathlib import Path

import pytest

from portal.web import caddy
from portal.web.accounts import Accounts
from portal.web.serve import make_server
from portal.web.usage import GB, Usage
from portal.common import security
from test_serve import get




@pytest.fixture
def made(tmp_path):
    folder = tmp_path / "library" / "captures" / "2026" / "2026_03" / "venice 1"
    (folder / "images").mkdir(parents=True)
    (folder / "a.L1C.nc").write_bytes(bytes(range(100)))
    (folder / "images" / "thumb.webp").write_bytes(b"w")
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    (elsewhere / "b.L1C.nc").write_bytes(b"b" * 10)
    catalog = tmp_path / "catalog"
    catalog.mkdir()
    (catalog / "captures.json").write_text("{}")
    db = sqlite3.connect(catalog / "catalog.sqlite")
    db.executescript("CREATE TABLE products (folder TEXT, file TEXT); CREATE TABLE dataset_captures (dataset TEXT, capture TEXT, folder TEXT);")
    for f, name in ((folder, "a.L1C.nc"), (folder, "images/thumb.webp"), (elsewhere, "b.L1C.nc")):
        db.execute("INSERT INTO products VALUES (?, ?)", (str(f), name))
    db.execute("INSERT INTO dataset_captures VALUES ('d', 'venice_1', ?)", (str(folder),))
    db.execute("INSERT INTO dataset_captures VALUES ('d', 'oslo_1', ?)", (str(elsewhere),))
    db.commit()
    db.close()
    (tmp_path / "reports").mkdir()
    (tmp_path / "reports" / "facts.json").write_text("{}")
    s = make_server(catalog, port=0, reports=tmp_path / "reports", accounts=tmp_path / "portal" / "accounts.sqlite", proxy_files=True)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield s.server_address[1], tmp_path
    s.shutdown()


def test_checked_files_are_handed_to_caddy(made):
    port, _ = made
    status, body, h = get(port, "/files/d/venice_1/a.L1C.nc")
    assert status == 200 and body == b"" and h["X-Accel-Redirect"] == "/_internal/library/captures/2026/2026_03/venice%201/a.L1C.nc"
    assert "attachment" in h["Content-Disposition"] and h["Cache-Control"] == "no-cache" and h["X-Frame-Options"] == "DENY"
    assert get(port, "/files/d/venice_1/images/thumb.webp")[2]["X-Accel-Redirect"].endswith("venice%201/images/thumb.webp")
    assert get(port, "/files/d/venice_1/images/thumb.webp")[2]["Cache-Control"] == "max-age=3600"
    assert get(port, "/catalog/captures.json")[2]["X-Accel-Redirect"] == "/_internal/catalog/captures.json"
    assert get(port, "/reports/facts.json")[2]["X-Accel-Redirect"] == "/_internal/reports/facts.json"
    assert get(port, "/")[2]["X-Accel-Redirect"] == "/_internal/site/index.html"
    assert get(port, "/files/d/venice_1/none.nc")[0] == 404 and "X-Accel-Redirect" not in get(port, "/files/d/venice_1/none.nc")[2]
    status, body, h = get(port, "/files/d/oslo_1/b.L1C.nc")                   # not in a folder Caddy knows: sent here
    assert status == 200 and body == b"b" * 10 and "X-Accel-Redirect" not in h
    assert "X-Accel-Redirect" not in get(port, "/api/me")[2]


def test_charged_when_handed_over(made):
    port, tmp_path = made
    people = Accounts(tmp_path / "portal" / "accounts.sqlite")
    ann = "session=" + people.join(people.invite("ann", "view download order request datasets feature"), "a long password")
    data = "/files/d/venice_1/a.L1C.nc"
    assert get(port, data, Cookie=ann)[0] == 200 and get(port, data, Cookie=ann, Range="bytes=90-")[0] == 200
    assert get(port, data, "HEAD", Cookie=ann)[0] == 200 and get(port, "/files/d/venice_1/images/thumb.webp", Cookie=ann)[0] == 200
    u = Usage(people)
    assert u.used("ann", 0) == {"units": 0, "bytes": 110, "files": 1, "captures": 1, "runs": 0}      # the whole file, the range; not HEAD or pictures
    u.set_settings({"quota_download_gb": 1})
    u.record("ann", "download", bytes=int(GB) - 150, ref="d/venice_1/big.nc", detail="venice_1")
    status, body, h = get(port, data, Cookie=ann)
    assert status == 402 and b"download quota" in body and "X-Accel-Redirect" not in h
    assert get(port, data, Cookie=ann, Range="bytes=0-9")[0] == 200                           # 10 bytes still fit


def test_the_proxy_address_is_trusted(made):
    port, tmp_path = made
    for _ in range(12):                                                        # the limit is per visitor (X-Forwarded-For) and per name
        get(port, "/files/d/venice_1/images/thumb.webp", **{"X-Forwarded-For": "10.0.0.1"})
    from portal.web.serve import Handler
    h = Handler.__new__(Handler)
    h.secure, h.proxy_files, h.client_address = False, True, ("127.0.0.1", 1)
    h.headers = {"X-Forwarded-For": "1.2.3.4, 10.0.0.9"}
    assert h.address() == "10.0.0.9"
    h.proxy_files = False
    assert h.address() == "127.0.0.1"


def test_caddyfile(tmp_path):
    root = tmp_path / "H"
    text = caddy.caddyfile("127.0.0.1:8123", "127.0.0.1:8124", root=root)
    assert "http://:8123 {" in text and "bind 127.0.0.1" in text and "reverse_proxy 127.0.0.1:8124" in text and "auto_https off" in text
    for name in ("library", "catalog", "reports"):
        assert f'root * "{root / name}"' in text and f"uri strip_prefix /_internal/{name}" in text
    assert f'root * "{caddy.SITE}"' in text and "handle /_internal/* {\n\t\trespond 404" in text
    assert str(root / "portal") not in text.replace(f"admin unix/{root / 'portal' / 'caddy-admin.sock'}", "")     # never the accounts' folder
    for name, value in security.HEADERS:
        assert f">{name} " in text and value.replace('"', '\\"') in text
    https = caddy.caddyfile(":443", "127.0.0.1:8124", "portal.example.org", "~/c.pem", "~/k.pem", root=root)
    assert "portal.example.org {" in https and "auto_https off" not in https and f'tls "{Path("~/c.pem").expanduser()}"' in https


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.mark.skipif(caddy.caddy_binary() is None, reason="no caddy here")
def test_through_caddy(made):
    port, tmp_path = made
    front = free_port()
    conf = tmp_path / "Caddyfile"
    conf.write_text(caddy.caddyfile(f"127.0.0.1:{front}", f"127.0.0.1:{port}", root=tmp_path).replace(f"unix/{tmp_path / 'portal' / 'caddy-admin.sock'}", "off"))
    p = subprocess.Popen([caddy.caddy_binary(), "run", "--config", str(conf), "--adapter", "caddyfile"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            try:
                get(front, "/api/health")
                break
            except OSError:
                time.sleep(0.05)
        status, body, h = get(front, "/files/d/venice_1/a.L1C.nc", Range="bytes=10-19")
        assert status == 206 and body == bytes(range(10, 20)) and "attachment" in h["Content-Disposition"] and "X-Accel-Redirect" not in h
        status, body, h = get(front, "/files/d/venice_1/a.L1C.nc")
        assert status == 200 and body == bytes(range(100)) and h["X-Frame-Options"] == "DENY" and "Etag" in h
        assert get(front, "/files/d/venice_1/a.L1C.nc", **{"If-None-Match": h["Etag"]})[0] == 304
        assert get(front, "/_internal/library/captures/2026/2026_03/venice%201/a.L1C.nc")[0] == 404
        assert get(front, "/_internal/site/index.html")[0] == 404
        status, body, h = get(front, "/app.js", **{"Accept-Encoding": "gzip"})
        assert status == 200 and h["Content-Encoding"] == "gzip" and h["Content-Security-Policy"] == security.policy()
        assert get(front, "/files/d/oslo_1/b.L1C.nc")[1] == b"b" * 10
        assert get(front, "/api/me")[0] == 200
    finally:
        p.terminate()
        p.wait(10)
