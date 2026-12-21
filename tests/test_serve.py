import http.client
import sqlite3
import threading

import pytest

from portal.web.serve import make_server


@pytest.fixture
def server(tmp_path):
    folder = tmp_path / "lib" / "standard" / "captures" / "venice_1"
    (folder / "images").mkdir(parents=True)
    (folder / "a.L1C.nc").write_bytes(bytes(range(100)))
    (folder / "images" / "thumb.webp").write_bytes(b"w")
    (folder / "state.json").write_text("secret")
    catalog = tmp_path / "catalog"
    catalog.mkdir()
    (catalog / "captures.json").write_text("{}")
    (catalog / "private.json").write_text("{}")
    db = sqlite3.connect(catalog / "catalog.sqlite")
    db.executescript("CREATE TABLE products (folder TEXT, file TEXT); CREATE TABLE dataset_captures (dataset TEXT, capture TEXT, folder TEXT);")
    for name in ("a.L1C.nc", "images/thumb.webp", "gone.nc"):
        db.execute("INSERT INTO products VALUES (?, ?)", (str(folder), name))
    db.execute("INSERT INTO dataset_captures VALUES ('d', 'venice_1', ?)", (str(folder),))
    db.commit()
    db.close()
    report = tmp_path / "reports" / "standard" / "venice_1"
    (report / "masks").mkdir(parents=True)
    (report / "page.json").write_text("the page")
    (report / "masks" / "m.png").write_bytes(b"p")
    (report / "report.json").write_text("{}")
    (tmp_path / "reports" / "standard" / "other").mkdir()
    (tmp_path / "reports" / "standard" / "other" / "page.json").write_text("not in the catalog")
    s = make_server(catalog, port=0, reports=tmp_path / "reports", accounts=tmp_path / "accounts.sqlite")
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield s.server_address[1]
    s.shutdown()


def get(port, path, method="GET", **headers):
    c = http.client.HTTPConnection("127.0.0.1", port)
    c.request(method, path, headers=headers)
    r = c.getresponse()
    return r.status, r.read(), r.headers           # names in any case


def test_site_and_catalog(server):
    assert get(server, "/")[0] == 200 and b"HYPSO" in get(server, "/")[1]
    assert get(server, "/app.js")[0] == 200 and get(server, "/catalog/captures.json")[1] == b"{}"


def test_listed_files(server):
    status, body, headers = get(server, "/files/d/venice_1/a.L1C.nc")
    assert status == 200 and len(body) == 100 and "attachment" in headers["Content-Disposition"]
    assert get(server, "/files/d/venice_1/images/thumb.webp")[2]["Content-Type"] == "image/webp"
    assert get(server, "/files/d/venice_1/a.L1C.nc", "HEAD")[1] == b""


def test_downloads_can_go_on(server):
    status, body, headers = get(server, "/files/d/venice_1/a.L1C.nc", Range="bytes=90-")
    assert status == 206 and body == bytes(range(90, 100)) and headers["Content-Range"] == "bytes 90-99/100"
    assert get(server, "/files/d/venice_1/a.L1C.nc", Range="bytes=-5")[1] == bytes(range(95, 100))
    assert get(server, "/files/d/venice_1/a.L1C.nc", Range="bytes=200-")[0] == 416


@pytest.mark.parametrize("path", ["/files/d/venice_1/state.json", "/files/x/venice_1/a.L1C.nc", "/files/d/other/a.L1C.nc", "/files/d/venice_1/gone.nc",
                                  "/files/d/venice_1/../venice_1/a.L1C.nc", "/files/d/venice_1/%2e%2e/%2e%2e/secret", "/catalog/private.json",
                                  "/catalog/catalog.sqlite", "/../portal/serve.py", "/%2e%2e/portal/serve.py", "/..%2fportal/serve.py", "/files/d/venice_1",
                                  "/index.html%00", "/js/%00core.js", "/files/d/venice_1/a.L1C.nc%00"])
def test_nothing_else(server, path):
    assert get(server, path)[0] == 404


def test_only_this_machine(tmp_path):
    s = make_server(tmp_path, port=0)
    assert s.server_address[0] == "127.0.0.1"
    s.server_close()


def test_reports(server):
    assert get(server, "/reports/available.json")[1] == b'["venice_1"]'
    assert get(server, "/reports/d/venice_1/page.json")[1] == b"the page"
    assert get(server, "/reports/d/venice_1/masks/m.png")[0] == 200
    for path in ("d/other/page.json", "d/venice_1/../other/page.json", "d/venice_1/%2e%2e/other/page.json", "d/venice_1/..%2fother%2fpage.json",
                 "x/venice_1/page.json", "d/venice_1/", "d/venice_1", "d/venice_1.log", "d/"):
        assert get(server, "/reports/" + path)[0] == 404, path


def test_what_roles_may(server, tmp_path):
    from portal.web.accounts import Accounts
    people = Accounts(tmp_path / "accounts.sqlite")
    cookie = {r: "session=" + people.join(people.invite(f"p{len(r)}", r), "a long password") for r in ("view", "view download", "view download order request datasets feature")}
    data, picture = "/files/d/venice_1/a.L1C.nc", "/files/d/venice_1/images/thumb.webp"
    assert [get(server, data, Cookie=cookie[r])[0] for r in cookie] == [403, 200, 200]
    assert get(server, data, Cookie=cookie["view"], Range="bytes=90-")[0] == 403
    assert [get(server, picture, Cookie=cookie[r])[0] for r in cookie] == [200, 200, 200]
    assert get(server, data)[0] == 200
    s = make_server(tmp_path / "catalog", port=0, reports=tmp_path / "reports", accounts=tmp_path / "accounts.sqlite", visitors="view")
    threading.Thread(target=s.serve_forever, daemon=True).start()
    assert get(s.server_address[1], data)[0] == 403 and get(s.server_address[1], picture)[0] == 200
    s.shutdown()
    for r in ("view", "view download"):
        user = people.user(cookie[r].split("=", 1)[1])
        for act in (lambda: people.save_order(user, "x", ["c_1"], ["L1C"]), lambda: people.add_request(user, "target", {}), lambda: people.add_set(user, {"name": "x"})):
            with pytest.raises(Exception, match="your account cannot"):
                act()


def test_a_script_downloads_with_its_key(server, tmp_path):
    from portal.web.accounts import Accounts
    people = Accounts(tmp_path / "accounts.sqlite")
    ann = people.user(people.join(people.invite("ann"), "a long password"))
    key = people.download_key(ann, ["venice_1"])
    s = make_server(tmp_path / "catalog", port=0, reports=tmp_path / "reports", accounts=tmp_path / "accounts.sqlite", require_login=True, visitors="view")
    threading.Thread(target=s.serve_forever, daemon=True).start()
    port, data = s.server_address[1], "/files/d/venice_1/a.L1C.nc"
    assert get(port, data)[0] == 401 and get(port, data, **{"X-Download-Key": "no"})[0] == 401
    assert get(port, data, **{"X-Download-Key": key})[0] == 200
    assert get(port, "/catalog/captures.json", **{"X-Download-Key": key})[0] == 401
    assert get(port, "/app.js")[0] == 200 and get(port, "/js/core.js")[0] == 200            # the page and its script, without signing in
    s.shutdown()


def test_stop_and_status(tmp_path):
    import socket
    import subprocess
    import sys
    import time as _time
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    (tmp_path / "catalog").mkdir()
    common = ["--catalog", str(tmp_path / "catalog"), "--reports", str(tmp_path / "reports"), "--accounts", str(tmp_path / "p" / "a.sqlite"), "--port", str(port)]
    run = lambda *more: subprocess.run([sys.executable, "-m", "portal.serve", *common, *more], capture_output=True, text=True, timeout=30)  # noqa: E731
    assert run("--status").returncode == 1 and run("--stop").returncode == 1                  # nothing running
    proc = subprocess.Popen([sys.executable, "-m", "portal.serve", *common], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        pid = tmp_path / "p" / f"serve-{port}.pid"
        for _ in range(100):
            if pid.exists():
                break
            _time.sleep(0.1)
        assert run("--status").returncode == 0
        done = run("--stop")
        assert done.returncode == 0 and "stopped" in done.stdout
        assert proc.wait(timeout=10) == 0 and not pid.exists()
    finally:
        proc.kill()


def test_files_by_capture_alone(server, tmp_path):
    """files|reports|swaths/<capture>/...: the address the site uses (one folder per capture, whichever dataset lists it);
    the older one with the dataset still works for scripts and links made before."""
    assert get(server, "/files/venice_1/a.L1C.nc")[1] == bytes(range(100))
    assert get(server, "/files/venice_1/images/thumb.webp")[0] == 200 and get(server, "/files/d/venice_1/images/thumb.webp")[0] == 200
    assert get(server, "/reports/venice_1/page.json")[1] == b"the page" and get(server, "/reports/venice_1/masks/m.png")[0] == 200
    for bad in ("/files/venice_1/state.json", "/files/venice_1/gone.nc", "/files/other/a.L1C.nc", "/files/venice_1/../venice_1/a.L1C.nc", "/reports/other/page.json", "/files/venice_1"):
        assert get(server, bad)[0] == 404, bad
    from portal.web.accounts import Accounts
    people = Accounts(tmp_path / "accounts.sqlite")
    key = people.download_key(people.user(people.join(people.invite("ann"), "a long password")), ["venice_1"])
    s = make_server(tmp_path / "catalog", port=0, reports=tmp_path / "reports", accounts=tmp_path / "accounts.sqlite", require_login=True, visitors="view")
    threading.Thread(target=s.serve_forever, daemon=True).start()
    port = s.server_address[1]
    assert get(port, "/files/venice_1/a.L1C.nc")[0] == 401 and get(port, "/files/venice_1/a.L1C.nc", **{"X-Download-Key": key})[0] == 200
    s.shutdown()


def test_files_in_year_and_month_folders(tmp_path):
    """files|reports|swaths/YYYY/YYYY_MM/<capture>/...: the library's layout, as the site and the view-only copy have it."""
    name = "venice_2025-03-04T10-38-05Z"
    folder = tmp_path / "lib" / name
    (folder / "images").mkdir(parents=True)
    (folder / "images" / "thumb.webp").write_bytes(b"w")
    catalog = tmp_path / "catalog"
    catalog.mkdir()
    (catalog / "captures.json").write_text("{}")
    db = sqlite3.connect(catalog / "catalog.sqlite")
    db.executescript("CREATE TABLE products (folder TEXT, file TEXT); CREATE TABLE dataset_captures (dataset TEXT, capture TEXT, folder TEXT);")
    db.execute("INSERT INTO products VALUES (?, 'images/thumb.webp')", (str(folder),))
    db.execute("INSERT INTO dataset_captures VALUES ('d', ?, ?)", (name, str(folder)))
    db.commit()
    db.close()
    s = make_server(catalog, port=0, reports=tmp_path / "reports", accounts=tmp_path / "accounts.sqlite")
    threading.Thread(target=s.serve_forever, daemon=True).start()
    port = s.server_address[1]
    for path in (f"/files/2025/2025_03/{name}/images/thumb.webp", f"/files/{name}/images/thumb.webp", f"/files/d/{name}/images/thumb.webp"):
        assert get(port, path)[0] == 200, path
    assert get(port, f"/files/2025/2025_04/{name}/images/thumb.webp")[0] == 404          # not its month
    s.shutdown()
