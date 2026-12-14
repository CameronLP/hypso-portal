"""The watchdog: the server and the worker checked from outside, the admins told once when down and once when back."""
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from portal import watchdog
from portal.common import outbox
from portal.web.accounts import Accounts


def test_two_strikes_then_told_once_then_back():
    ok, bad = {"server": "", "worker": ""}, {"server": "HTTP 502", "worker": ""}
    s, text = watchdog.step({}, bad, 1000)
    assert text == "" and s["strikes"]["server"] == 1                  # once may be a restart
    s, text = watchdog.step(s, bad, 1600)
    assert "is down" in text and "HTTP 502" in text and s["told"] == ["server"]
    s, text = watchdog.step(s, bad, 2200)
    assert text == ""                                                   # told already
    s, text = watchdog.step(s, {"server": "HTTP 502", "worker": "no heartbeat"}, 2800)
    assert text == "" and s["strikes"]["worker"] == 1
    s, text = watchdog.step(s, {"server": "HTTP 502", "worker": "no heartbeat"}, 3400)
    assert "worker" in text and "website" in text and s["told"] == ["server", "worker"]
    s, text = watchdog.step(s, {"server": "", "worker": "no heartbeat"}, 4000)
    assert text == ""                                                   # not all back yet
    s, text = watchdog.step(s, ok, 4600)
    assert "is back" in text and "after about 50 min" in text and s["told"] == []
    s, text = watchdog.step(s, ok, 5200)
    assert text == ""


def test_check_worker(tmp_path):
    assert watchdog.check_worker(tmp_path) == "no heartbeat"
    outbox.beat(tmp_path)
    assert watchdog.check_worker(tmp_path) == ""
    outbox.write_json(tmp_path / "portal" / "worker.json", {"pid": 1, "time": time.time() - 600})
    assert watchdog.check_worker(tmp_path) == "last heartbeat 10 min ago"


@pytest.fixture
def site():
    answer = {"code": 200, "body": {"ok": True, "catalog": True, "accounts": True}}

    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            data = json.dumps(answer["body"]).encode()
            self.send_response(answer["code"])
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *a):
            pass
    server = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}", answer
    server.shutdown()
    server.server_close()


def test_check_server(site):
    url, answer = site
    assert watchdog.check_server(url) == ""
    answer.update(code=503, body={"ok": False, "catalog": False, "accounts": True})
    assert watchdog.check_server(url) == "HTTP 503"
    answer.update(code=200)
    assert watchdog.check_server(url) == "unhealthy: ok, catalog"
    assert watchdog.check_server("http://127.0.0.1:9", timeout=2).startswith(("ConnectionRefusedError", "URLError"))


def test_the_admins_are_mailed_directly_and_noted(site, tmp_path, monkeypatch):
    url, _ = site
    root = tmp_path / "root"
    (root / "reports").mkdir(parents=True)
    (root / "portal").mkdir()
    a = Accounts(root / "a.sqlite")
    boss = a.user(a.join(a.invite("boss", "admin"), "a long password"))
    quiet = a.user(a.join(a.invite("quiet", "admin"), "a long password"))
    ann = a.user(a.join(a.invite("ann", "view"), "a long password"))
    for who, address, topics in ((boss, "boss@example.org", {}), (quiet, "quiet@example.org", {"down": False}), (ann, "ann@example.org", {})):
        a.set_settings(who, {"email": address, "email_notices": True, "topics": topics})
        with a._db() as db:
            db.execute("UPDATE profiles SET settings = json_set(settings, '$.email_verified', json('true')) WHERE user = ?", (who["id"],))
    assert a.admin_addresses("down") == ["boss@example.org"]
    with a._db() as db:
        queued = db.execute("SELECT count(*) FROM mails").fetchone()[0]       # the addresses' confirmations
    sent = []
    monkeypatch.setattr(watchdog.mail, "send", lambda m, s=None: sent.append((m["To"], m["Subject"])))
    args = ["--url", url, "--accounts", str(root / "a.sqlite"), "--reports", str(root / "reports")]
    assert watchdog.main(args) == 1                                     # the worker has no heartbeat: 1 strike
    assert sent == []
    assert watchdog.main(args) == 1
    assert [to for to, _ in sent] == ["boss@example.org"] and "down" in sent[0][1]
    notes = a.inbox(boss)
    assert len(notes) == 1 and notes[0]["kind"] == "down" and "worker" in notes[0]["text"]
    assert len(a.inbox(quiet)) == 1 and a.inbox(ann) == []              # the Inbox of every admin, mail by their topics
    with a._db() as db:
        assert db.execute("SELECT count(*) FROM mails").fetchone()[0] == queued     # not through the worker's queue
    watchdog.main(args)
    assert len(sent) == 1                                               # told once
    outbox.beat(root)
    assert watchdog.main(args) == 0
    assert len(sent) == 2 and "back" in sent[1][1]
    state = json.loads((root / "portal" / "watchdog.json").read_text())
    assert state["told"] == [] and state["mailed"] == 1


def test_told_again_when_telling_failed(site, tmp_path, monkeypatch):
    url, _ = site
    root = tmp_path / "root"
    (root / "reports").mkdir(parents=True)
    (root / "portal").mkdir()
    monkeypatch.setattr(watchdog, "tell", lambda text, path: 1 / 0)
    args = ["--url", url, "--accounts", str(root / "a.sqlite"), "--reports", str(root / "reports")]
    watchdog.main(args)
    watchdog.main(args)
    assert json.loads((root / "portal" / "watchdog.json").read_text())["told"] == []     # tried again next time
