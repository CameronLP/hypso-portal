"""The Starlette server (portal.web.serve) answers every route as the old http.server one did (tests/old_serve.py, frozen at
the switch): the same calls, as a visitor and as people of each role, on two identical worlds, give the same status, body
and headers. Removed with old_serve.py once the old server is gone for good."""
import gzip
import http.client
import importlib.util
import json
import re
import sqlite3
import threading
from pathlib import Path

import pytest

from portal.web import serve as new
from portal.web.accounts import Accounts

spec = importlib.util.spec_from_file_location("old_serve", Path(__file__).with_name("old_serve.py"))
old = importlib.util.module_from_spec(spec)
spec.loader.exec_module(old)

ASK = {"captures": ["venice_1 HYPSO-2"], "methods": ["dps"], "reason": "x"}
ROLES = (("boss", "admin"), ("ann", "view download order request datasets feature"), ("vic", "view"))
HEADERS = ("content-type", "cache-control", "content-disposition", "content-range", "content-encoding", "accept-ranges", "x-accel-redirect",
           "vary", "content-security-policy", "x-frame-options", "x-content-type-options")


def world(base: Path) -> dict:
    """Catalog, files, reports, the queue and a request; people of each role, signed in."""
    folder = base / "library" / "captures" / "venice_1"
    (folder / "images").mkdir(parents=True)
    (folder / "a.L1C.nc").write_bytes(bytes(range(256)) * 40)
    (folder / "images" / "thumb.webp").write_bytes(b"w")
    catalog, reports, tree = base / "catalog", base / "reports", base / "tree"
    for f in (catalog, reports / "standard" / "venice_1" / "masks", tree / "datasets/korea", base / "queue/done", base / "queue/cleared"):
        f.mkdir(parents=True)
    (catalog / "captures.json").write_text(json.dumps({"captures": [{"name": "venice_1", "datasets": [{"dataset": "d"}]}]}) + " " * 2000)
    (catalog / "datasets.json").write_text(json.dumps({"datasets": [{"name": "d"}]}))
    (catalog / "private.json").write_text("{}")
    db = sqlite3.connect(catalog / "catalog.sqlite")
    db.executescript("CREATE TABLE products (folder TEXT, file TEXT); CREATE TABLE dataset_captures (dataset TEXT, capture TEXT, folder TEXT);")
    for name in ("a.L1C.nc", "images/thumb.webp"):
        db.execute("INSERT INTO products VALUES (?, ?)", (str(folder), name))
    db.execute("INSERT INTO dataset_captures VALUES ('d', 'venice_1', ?)", (str(folder),))
    db.commit()
    db.close()
    (reports / "standard" / "venice_1" / "page.json").write_text("{}")
    (reports / "standard" / "venice_1" / "masks" / "m.png").write_bytes(b"p")
    (reports / "report.json").write_text("{}")
    (tree / "datasets/korea/workflow.yaml").write_text("dataset: korea\npassword: hunter2\n")
    people = Accounts(base / "a.sqlite")
    cookies = {n: people.join(people.invite(n, r), "a long password") for n, r in ROLES}
    request = people.add_request(people.user(cookies["ann"]), "processing", ASK)
    people.set_request(request, "queued")
    (base / "requests" / str(request)).mkdir(parents=True)
    (base / "requests" / str(request) / "workflow.yaml").write_text("dataset: request-1\n")
    (base / "queue" / f"20261207T100000_1_request-{request}.job").write_text(f"request-{request}\n0\n\n")
    (base / "queue/20261207T100001_2_korea.job").write_text("korea\n0\n\n")
    return {"cookies": cookies, "catalog": catalog, "reports": reports, "accounts": base / "a.sqlite", "tree": tree}


def start(module, w: dict, **options):
    s = module.make_server(w["catalog"], port=0, reports=w["reports"], accounts=w["accounts"], tree=w["tree"], **options)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


def call(port, method, path, cookie=None, data=None, **headers):
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
    h = {**({"Cookie": f"session={cookie}"} if cookie else {}), **headers}
    if method == "POST":
        h = {"Content-Type": "application/json", "Origin": f"http://127.0.0.1:{port}", **h}
    c.request(method, path, data if isinstance(data, (bytes, type(None))) else json.dumps(data), h)
    r = c.getresponse()
    return r.status, r.read(), {k.lower(): v for k, v in r.getheaders()}


def normal(answer, base: Path, port: int):
    """What must be the same: the status, the body (unzipped; the world's folder, the port and session tokens made equal)
    and the headers that matter. The old server's own error pages (HTML) and the new plain ones differ: status only."""
    status, body, headers = answer
    if headers.get("content-encoding") == "gzip":
        body = gzip.decompress(body)
    text = body.decode("latin-1").replace(str(base), "<base>").replace(str(port), "<port>")
    if (headers.get("content-type") or "").startswith("application/json") and '"lines": [' in text:   # charges: in any order (both servers
        value = json.loads(text)                                                                     # charge as the last bytes go out)
        value["lines"] = sorted(json.dumps({k: v for k, v in x.items() if k != "id"}, sort_keys=True) for x in value["lines"])
        text = json.dumps(value)
    text = re.sub(r"\d{4}-\d\d-\d\d[T ]\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)?", "<time>", text)
    text = re.sub(r"\b1[7-9]\d{8}(\.\d+)?\b", "<epoch>", text)                        # seconds since 1970
    text = re.sub(r'"(memory_gb|disk_tb|load)": [0-9.]+', r'"\1": <machine>', text)
    text = re.sub(r'"key": "[\w-]+"', '"key": "<key>"', text)
    text = re.sub(r'"api_only": (true|false), |"api_keys": (true|false), |, "api_keys": \[[^\]]*\]', "", text)     # added with API keys (TODO 173), not in the old server
    text = re.sub(r', "request_states": \[[^\]]*\]', "", text)                       # the admin overview's counts (TODO 184), not in the old server
    runlog = re.match(r'\{"id": \d+, "status": "\w+", "log": ', text)        # its length differs: the fields below
    text = re.sub(r', "start": \d+, "size": \d+, "progress": \{.*?\}, "steps": \{.*?\}, "failures": \{.*?\}', "", text)   # the run log's view (TODO 176), not in the old server
    kept = {k: headers.get(k) for k in HEADERS}
    kept["set-cookie"] = re.sub(r"session=[^;]+", "session=<token>", headers.get("set-cookie", ""))
    kept["etag"] = bool(headers.get("etag"))
    if headers.get("content-encoding") != "gzip" and status != 304 and "<epoch>" not in text and "<time>" not in text and "<machine>" not in text and not runlog:
        kept["content-length"] = headers.get("content-length")
    if status >= 400 and (headers.get("content-type") or "").startswith(("text/html", "text/plain")):
        return status
    return status, text, kept


GETS = ["/", "/index.html", "/app.js", "/js/core.js", "/style.css", "/icon.svg", "/vendor/maplibre-gl.css", "/catalog/captures.json", "/catalog/datasets.json",
        "/catalog/private.json", "/catalog/catalog.sqlite", "/files/d/venice_1/a.L1C.nc", "/files/d/venice_1/a.L1C.nc?check", "/files/d/venice_1/images/thumb.webp",
        "/files/d/venice_1/../venice_1/a.L1C.nc", "/files/d/venice_1/%2e%2e/%2e%2e/secret", "/..%2fportal/serve.py", "/%2e%2e/portal/serve.py", "/files/d/venice_1",
        "/reports/available.json", "/reports/report.json", "/reports/d/venice_1/page.json", "/reports/d/venice_1/masks/m.png", "/reports/d/other/page.json",
        "/swaths/d/venice_1/x.webp", "/api/preview/HYPSO-2/x/rgb.png", "/api/health", "/api/me", "/api/admin", "/api/admin/", "/api/admin/usage", "/api/admin/logs/steps",
        "/api/admin/logs/jobs", "/api/admin/logs/actions", "/api/admin/logs/other", "/api/admin/log/x/y", "/api/admin/nothing", "/api/ratings", "/api/ratings/venice_1",
        "/api/ratings/nope", "/api/featured", "/api/popular", "/api/hidden", "/api/places", "/api/usage", "/api/sets", "/api/queue", "/api/requests/1/log",
        "/api/requests/2/log", "/api/requests/x/log", "/api/requests/of/venice_1", "/api/requests/of/bad%24name", "/api/requests/open",
        "/api/queue/file/waiting/20261207T100001_2_korea.job", "/api/queue/file/waiting/20261207T100000_1_request-1.job", "/api/queue/file/bad/x.job",
        "/api/setups", "/api/decide", "/api/orders", "/api/requests", "/api/inbox", "/api/profile", "/api/my_data", "/api/nothing", "/nothing", "/api"]


@pytest.fixture
def worlds(tmp_path):
    return world(tmp_path / "old"), world(tmp_path / "new"), tmp_path


@pytest.mark.parametrize("options", [{}, {"require_login": True}, {"visitors": "view"}, {"proxy_files": True}])
def test_every_page_answers_the_same(worlds, options):
    w_old, w_new, tmp = worlds
    a, b = start(old, w_old, **options), start(new, w_new, **options)
    try:
        differ = []
        for who in (None, "boss", "ann", "vic"):
            for path in GETS:
                for method, extra in (("GET", {}), ("HEAD", {}), ("GET", {"Range": "bytes=100-199"}), ("GET", {"Accept-Encoding": "gzip"})):
                    if method == "HEAD" and path.startswith("/api/") or extra and not path.startswith(("/files", "/catalog/captures", "/app.js")):
                        continue
                    x = normal(call(a.server_address[1], method, path, w_old["cookies"].get(who), **extra), tmp / "old", a.server_address[1])
                    y = normal(call(b.server_address[1], method, path, w_new["cookies"].get(who), **extra), tmp / "new", b.server_address[1])
                    if x != y:
                        differ.append((who, method, path, extra, x, y))
        assert not differ, "\n\n".join(map(shown, differ[:5]))
    finally:
        a.shutdown()
        b.shutdown()


def shown(d) -> str:
    """Where two answers part, briefly."""
    *what, x, y = d
    if isinstance(x, tuple) and isinstance(y, tuple) and x[0] == y[0] and x[1] != y[1]:
        i = next(i for i, (p, q) in enumerate(zip(x[1] + "\0", y[1] + "\0")) if p != q)
        return f"{what}: body at {i}: {x[1][max(0, i - 80):i + 80]!r} / {y[1][max(0, i - 80):i + 80]!r}"
    if isinstance(x, tuple) and isinstance(y, tuple) and x[:2] == y[:2]:
        return f"{what}: headers {[(k, x[2][k], y[2].get(k)) for k in x[2] if x[2][k] != y[2].get(k)]}"
    return f"{what}: {str(x)[:300]} / {str(y)[:300]}"


POSTS = [("/api/login", None, {"name": "ann", "password": "wrong"}), ("/api/login", None, {"name": "ann", "password": "a long password"}),
         ("/api/nothing", None, {}), ("/api/seen", None, {}), ("/api/seen", "ann", {}), ("/api/profile", "ann", {"organisation": "x"}),
         ("/api/settings", "ann", {}), ("/api/sets/add", "ann", {"name": "mine", "captures": ["venice_1"]}), ("/api/ratings/set", "ann", {"capture": "venice_1", "stars": 4}),
         ("/api/ratings/set", "ann", {"capture": "nope", "stars": 4}), ("/api/favourites/set", "ann", {"captures": ["venice_1"], "on": True}),
         ("/api/hidden/set", "ann", {"capture": "venice_1", "hide": True}), ("/api/featured/set", "ann", {"capture": "venice_1", "on": True}),
         ("/api/orders", "ann", {"name": "o", "items": ["venice_1"]}), ("/api/orders/key", "ann", {"items": ["venice_1"]}), ("/api/orders/key", "ann", {"items": []}),
         ("/api/inbox/read", "ann", {}), ("/api/requests/withdraw", "ann", {"id": 99}), ("/api/queue", "ann", {"action": "pause"}),
         ("/api/admin/banner", "ann", {"text": "hello"}), ("/api/admin/banner", "boss", {"text": "hello"}), ("/api/admin/prune", "boss", {"days": 0}),
         ("/api/admin/nothing", "boss", {}), ("/api/admin/banner", None, {}), ("/api/queue", "boss", {"action": "move", "job": "nope", "where": "up"}),
         ("/api/requests/priority", "boss", {"id": 1, "priority": "high"}), ("/api/setup/save", "ann", {"name": "x"}), ("/api/places/add", "ann", {"name": "p"}),
         ("/api/delete_me", "vic", {"password": "wrong"}), ("/api/logout", "vic", {}), ("/api/me", "ann", b"not json"), ("/api/me", "ann", b"[1]")]


def test_every_action_answers_the_same(worlds):
    w_old, w_new, tmp = worlds
    a, b = start(old, w_old), start(new, w_new)
    try:
        differ = []
        for path, who, data in POSTS:
            x = normal(call(a.server_address[1], "POST", path, w_old["cookies"].get(who), data), tmp / "old", a.server_address[1])
            y = normal(call(b.server_address[1], "POST", path, w_new["cookies"].get(who), data), tmp / "new", b.server_address[1])
            if x != y:
                differ.append((path, who, x, y))
        for port, cookie in ((a.server_address[1], w_old["cookies"]["ann"]), (b.server_address[1], w_new["cookies"]["ann"])):
            assert call(port, "POST", "/api/seen", cookie, {}, Origin="http://elsewhere")[0] == 403
            assert call(port, "POST", "/api/seen", cookie, {}, **{"Content-Type": "text/plain"})[0] == 403
            assert call(port, "POST", "/api/seen", cookie, b"{}", **{"Content-Length": str(2 << 20)})[0] == 413      # said: not read
        assert not differ, "\n\n".join(map(shown, differ[:5]))
        for path in ("/api/sets", "/api/me", "/api/hidden", "/api/ratings", "/api/admin/logs/actions"):         # and left the same state behind
            x = normal(call(a.server_address[1], "GET", path, w_old["cookies"]["boss"]), tmp / "old", a.server_address[1])
            y = normal(call(b.server_address[1], "GET", path, w_new["cookies"]["boss"]), tmp / "new", b.server_address[1])
            assert x == y, path
    finally:
        a.shutdown()
        b.shutdown()


def test_a_download_is_charged_for_what_went_out(tmp_path):
    """The new server counts the bytes sent, like the old one did."""
    w = world(tmp_path)
    s = start(new, w)
    try:
        status, body, _ = call(s.server_address[1], "GET", "/files/d/venice_1/a.L1C.nc", w["cookies"]["ann"], Range="bytes=0-99")
        assert status == 206 and body == bytes(range(100))
        assert [(x["who"], x["bytes"]) for x in s.portal.usage.lines(limit=10)] == [("ann", 100)]
    finally:
        s.shutdown()
