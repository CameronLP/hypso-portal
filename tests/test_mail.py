"""E-mail: the queue and its limits, confirmed addresses, a new password by mail, invitations by mail, notices, signing in with a
mailed link (NTNU-style domains), and the worker that saves (no mail server) or sends."""
import json
import re
import smtplib
import threading

import pytest

from portal.common import mail
from portal.web import accounts as acc
from portal.web.accounts import AccountError, Accounts
from test_accounts import Clock, call


@pytest.fixture
def accounts(tmp_path, monkeypatch):
    for k in mail.KEYS + ("HYPSO_MAIL_CONFIG",):
        monkeypatch.delenv(k, raising=False)
    a = Accounts(tmp_path / "private" / "a.sqlite", Clock())
    a.site = "https://portal.example.org"
    return a


def queued(a, kind=None):
    with a._db() as db:
        return [dict(r) for r in db.execute("SELECT * FROM mails WHERE (? IS NULL OR kind = ?) ORDER BY id", (kind, kind))]


def link(body, what):
    return re.search(rf"#/{what}/([\w-]+)", body).group(1)


def member(a, name="ann"):
    session = a.join(a.invite(name, "view download order request datasets feature"), "a long password")
    return a.user(session)


def test_settings_file_and_safety(tmp_path, monkeypatch):
    for k in mail.KEYS + ("HYPSO_MAIL_CONFIG",):
        monkeypatch.delenv(k, raising=False)
    f = tmp_path / "mail.env"
    f.write_text("# the portal's mail\nHYPSO_MAIL_HOST=smtp.example.org\nHYPSO_MAIL_FROM=Portal <p@example.org>\nHYPSO_MAIL_PASSWORD='secret'\nOTHER=x\n")
    f.chmod(0o644)
    with pytest.raises(mail.MailError, match="chmod 600"):
        mail.settings({"HYPSO_MAIL_CONFIG": str(f)})
    f.chmod(0o600)
    s = mail.settings({"HYPSO_MAIL_CONFIG": str(f), "HYPSO_MAIL_SECURITY": "ssl"})
    assert s["HYPSO_MAIL_HOST"] == "smtp.example.org" and s["HYPSO_MAIL_PASSWORD"] == "secret" and s["HYPSO_MAIL_PORT"] == 465 and "OTHER" not in s
    assert not mail.configured(s)                                   # no portal address: the links would have nowhere to point
    assert mail.configured({**s, "HYPSO_PORTAL_URL": "https://p.example.org/"}) and mail.site_url({"HYPSO_PORTAL_URL": "https://p.example.org/"}) == "https://p.example.org"
    with pytest.raises(ValueError):
        mail.message("a@example.org\nBcc: b@example.org", "x", "y", s)       # no header injection
    m = mail.message("a@example.org", "Hello", "Body", {**s, "HYPSO_MAIL_REPLY_TO": "me@ntnu.no"})
    assert m["Reply-To"] == "me@ntnu.no" and m["Auto-Submitted"] == "auto-generated"


def test_confirm_an_address(accounts):
    a = accounts
    ann = member(a)
    assert a.set_settings(ann, {"email": "ann@example.org", "email_notices": True}) == {"verified": False, "sent": True}
    (m,) = queued(a, "verify")
    assert m["address"] == "ann@example.org" and "https://portal.example.org/#/verify/" in m["body"]
    token = link(m["body"], "verify")
    raw = a.path.read_bytes()
    assert token.encode() not in raw.replace(m["body"].encode(), b"")  # only its hash in the tokens
    assert a.set_settings(ann, {"email": "ann@example.org", "email_notices": True}) == {"verified": False, "sent": False}   # the same: not again
    assert a.set_settings(ann, {"email": "ann@example.org", "email_notices": True, "resend": True})["sent"]
    with pytest.raises(AccountError, match="not valid"):
        a.verify_email(token)                                      # the newest link counts
    token = link(queued(a, "verify")[-1]["body"], "verify")
    assert a.verify_email(token) == "ann@example.org"
    assert a.profile(ann)["settings"]["email_verified"] is True
    with pytest.raises(AccountError):
        a.verify_email(token)                                      # once
    assert a.set_settings(ann, {"email": "ann@example.org", "email_notices": True}) == {"verified": True, "sent": False}
    a.set_settings(ann, {"email": "new@example.org", "email_notices": True})       # another address: not confirmed
    assert a.profile(ann)["settings"]["email_verified"] is False
    a.clock.now += 3 * 86400
    with pytest.raises(AccountError):
        a.verify_email(link(queued(a, "verify")[-1]["body"], "verify"))         # too late


def test_notices_only_to_confirmed_addresses_that_want_them(accounts):
    a = accounts
    ann = member(a)
    a.set_settings(ann, {"email": "ann@example.org", "email_notices": True})
    with a._db() as db:
        a._tell(db, [ann["id"]], "Your request 3 was approved", "#/requests")
    assert not queued(a, "notice")                                 # not confirmed yet
    a.verify_email(link(queued(a, "verify")[-1]["body"], "verify"))
    with a._db() as db:
        a._tell(db, [ann["id"]], "Your request 3 was approved", "#/requests")
    (m,) = queued(a, "notice")
    assert "Your request 3 was approved" in m["subject"] and "https://portal.example.org/#/requests" in m["body"] and "switch them off" in m["body"]
    a.set_settings(ann, {"email": "ann@example.org", "email_notices": False})
    with a._db() as db:
        a._tell(db, [ann["id"]], "Again", "")
    assert len(queued(a, "notice")) == 1


def test_forgotten_password(accounts):
    a = accounts
    ann = member(a)
    a.forgot("ann", "1.2.3.4")
    assert not queued(a, "reset")                                  # no confirmed address: nothing, and the same answer
    a.set_settings(ann, {"email": "Ann@Example.org"})
    a.verify_email(link(queued(a, "verify")[-1]["body"], "verify"))
    a.forgot("nobody", "1.2.3.4")
    a.forgot("ann@example.org", "1.2.3.4")
    (m,) = queued(a, "reset")
    token = link(m["body"], "reset")
    old = a.login("ann", "a long password")
    with pytest.raises(AccountError):
        a.reset_password(token, "short")
    session = a.reset_password(token, "a new long password")       # the link survived the refused password
    assert a.user(session)["name"] == "ann" and a.user(old) is None
    with pytest.raises(AccountError):
        a.reset_password(token, "another long one")
    a.login("ann", "a new long password")
    for _ in range(5):
        a.forgot("ann", "1.2.3.4")
    assert len(queued(a, "reset")) <= 4                            # at most 3 an hour for one account


def test_limits(accounts, monkeypatch):
    a = accounts
    with a._db() as db:
        sent = [a._mail(db, "x@example.org", "notice", "s", "b") for _ in range(7)]
    assert sent == [True] * 5 + [False] * 2 and [m["state"] for m in queued(a)][-2:] == ["dropped", "dropped"]
    monkeypatch.setattr(acc, "MAIL_DAY", 6)
    with a._db() as db:
        assert a._mail(db, "y@example.org", "notice", "s", "b") is True and a._mail(db, "z@example.org", "notice", "s", "b") is False


def test_invitation_by_mail(accounts):
    a = accounts
    boss = member(a, "boss")
    a.set_permissions("boss", "admin".split())
    boss = a.user(a.login("boss", "a long password"))
    a.ask_account(None, {"name": "cara", "full_name": "Cara C", "contact_email": "cara@example.org", "reason": "research"}, "5.6.7.8")
    (r,) = a.account_requests()
    out = a._answer_account(boss, {"id": r["id"], "approve": True, "note": "welcome"})
    assert out["mailed"] == "cara@example.org" and out["token"]                # the admin still has the link
    (m,) = queued(a, "invite")
    assert link(m["body"], "join") == out["token"] and "cara" in m["body"] and "welcome" in m["body"]
    a.mail_done(m["id"], "sent")
    cara = a.user(a.join(out["token"], "a long password"))
    assert a.profile(cara)["settings"] == {"email": "cara@example.org", "email_verified": True, "email_notices": False}


def test_admin_invites_and_resets_by_mail(accounts):
    a = accounts
    member(a, "boss")
    a.set_permissions("boss", "admin".split())
    boss = a.user(a.login("boss", "a long password"))
    with pytest.raises(AccountError, match="not an e-mail"):
        a.manage(boss, "invite", {"name": "dan", "permissions": "view download order request datasets feature", "email": "dan at example"})
    out = a.manage(boss, "invite", {"name": "dan", "permissions": "view download order request datasets feature", "email": " dan@example.org "})
    assert out["mailed"] == "dan@example.org" and out["token"]                 # the admin still has the link
    (m,) = queued(a, "invite")
    assert m["address"] == "dan@example.org" and link(m["body"], "join") == out["token"] and "dan" in m["body"] and "password" not in m["body"].split("here:")[1]
    assert a.manage(boss, "invite", {"name": "eve", "permissions": "admin"}).get("mailed") is None    # an admin without an address: the link only
    a.mail_done(m["id"], "sent")
    dan = a.user(a.join(out["token"], "a long password"))
    assert a.profile(dan)["settings"]["email"] == "dan@example.org" and a.profile(dan)["settings"]["email_verified"]
    out = a.manage(boss, "reset", {"name": "dan"})                             # to the account's own address
    assert out["mailed"] == "dan@example.org" and link(queued(a, "reset")[-1]["body"], "join") == out["token"]
    assert a.manage(boss, "reset", {"name": "eve"})["mailed"] == ""             # none known: the link only
    out = a.manage(boss, "reset", {"name": "eve", "email": "eve@example.org"})
    assert out["mailed"] == "eve@example.org" and a.profile(a.user(a.join(out["token"], "a long password")))["settings"]["email"] == "eve@example.org"


def test_test_mail_from_management(accounts):
    a = accounts
    member(a, "boss")
    a.set_permissions("boss", "admin".split())
    boss = a.user(a.login("boss", "a long password"))
    with pytest.raises(AccountError, match="give an e-mail"):
        a.manage(boss, "mail_test", {})                                     # no own address yet
    assert a.manage(boss, "mail_test", {"email": "boss@example.org"})["mailed"] == "boss@example.org"
    (m,) = queued(a, "test")
    assert m["address"] == "boss@example.org" and "boss" in m["body"] and a.mails(5)[0]["kind"] == "test"
    ann = member(a)
    with pytest.raises(AccountError, match="only admins"):
        a.manage(ann, "mail_test", {"email": "ann@example.org"})


def test_topics_choose_what_comes_by_mail(accounts):
    a = accounts
    member(a, "boss")
    a.set_permissions("boss", "admin".split())
    boss, ann = a.user(a.login("boss", "a long password")), member(a)
    assert [x["key"] for x in a.profile(ann)["topics"]] == ["mine", "places", "shares"]
    assert [x["key"] for x in a.profile(boss)["topics"]] == ["mine", "places", "shares", "decide", "accounts", "failures", "library", "down"]
    for who, address in ((boss, "boss@example.org"), (ann, "ann@example.org")):
        a.set_settings(who, {"email": address, "email_notices": True, "topics": {"accounts": False, "nonsense": True}})
        with a._db() as db:
            db.execute("UPDATE profiles SET settings = json_set(settings, '$.email_verified', json('true')) WHERE user = ?", (who["id"],))
    assert a.profile(boss)["settings"]["topics"] == {"accounts": False}
    with a._db() as db:
        a._tell(db, [boss["id"]], "someone asks for an account", "#/admin/users", "accounts")   # not chosen: the Inbox only
        a._tell(db, [boss["id"]], "request 3 failed", "#/account/answer", "failures")
    assert [m["subject"] for m in queued(a, "notice")] == ["HYPSO Data Portal: request 3 failed"] and len(a.inbox(boss)) == 2
    with a._db() as db:
        db.execute("INSERT INTO requests (user, kind, data, status, created, changed) VALUES (?, 'processing', ?, 'running', 0, 0)", (ann["id"], '{"captures": ["venice_1"]}'))
        number = db.execute("SELECT max(id) FROM requests").fetchone()[0]
    a.set_request(number, "failed", "OC-SMART crashed", "worker")
    assert [m["address"] for m in queued(a, "notice")[1:]] == ["ann@example.org", "boss@example.org"]          # the requester, and the admins


def test_runs_cleared(accounts):
    a = accounts
    member(a, "boss")
    a.set_permissions("boss", "admin".split())
    boss = a.user(a.login("boss", "a long password"))
    a.manage(boss, "runs_clear", {"runs": {"aeronet_oc": 100.5, "snr": 7}})
    assert a.runs_cleared() == {"aeronet_oc": 100.5, "snr": 7.0}
    with pytest.raises(AccountError, match="runs"):
        a.manage(boss, "runs_clear", {"runs": {"../x": 1}})
    a.manage(boss, "runs_clear", {"restore": True})
    assert a.runs_cleared() == {}


def test_sign_in_with_a_mailed_link(accounts):
    a = accounts
    with pytest.raises(AccountError, match="not offered"):
        a.signin_ask("ola@ntnu.no")
    a.signin_domains = ("ntnu.no", "stud.ntnu.no")
    for bad in ("ola@gmail.com", "ola@evil-ntnu.no", "ola@ntnu.no.evil.org", "not an address"):
        with pytest.raises(AccountError, match="ending in @ntnu.no"):
            a.signin_ask(bad)
    a.signin_ask(" Ola.Nordmann@NTNU.no ", "9.9.9.9")
    token = link(queued(a, "signin")[-1]["body"], "signin")
    session = a.signin(token)
    ola = a.user(session)
    assert ola["name"] == "ola.nordmann" and "order" in ola["permissions"] and "request" in ola["permissions"]
    assert a.profile(ola)["settings"]["email_verified"] is True
    with pytest.raises(AccountError):
        a.signin(token)                                            # once
    with pytest.raises(AccountError):
        a.login("ola.nordmann", "")                                # no password to sign in with
    a.signin_ask("ola.nordmann@stud.ntnu.no")                      # another address, the same name: a name of its own
    other = a.user(a.signin(link(queued(a, "signin")[-1]["body"], "signin")))
    assert other["name"] == "ola.nordmann2"
    a.signin_ask("ola.nordmann@ntnu.no")                           # again: the same account
    assert a.user(a.signin(link(queued(a, "signin")[-1]["body"], "signin")))["name"] == "ola.nordmann"
    with pytest.raises(AccountError, match="stays"):
        a.set_settings(ola, {"email": "else@example.org"})
    a.change("ola.nordmann", enabled=0)
    a.signin_ask("ola.nordmann@ntnu.no")
    with pytest.raises(AccountError, match="disabled"):
        a.signin(link(queued(a, "signin")[-1]["body"], "signin"))
    a.clock.now += 31 * 60
    with pytest.raises(AccountError):
        a.signin(link(queued(a, "signin")[-1]["body"], "signin"))
    a.delete_me(other, "")                                          # without a password: its own account, once signed in


def test_the_worker_saves_or_sends(tmp_path, monkeypatch):
    for k in mail.KEYS + ("HYPSO_MAIL_CONFIG",):
        monkeypatch.delenv(k, raising=False)
    from portal.worker import Worker
    (tmp_path / "catalog").mkdir()
    w = Worker(tmp_path / "catalog", tmp_path / "root" / "reports", tmp_path / "a.sqlite", tree=tmp_path)
    with w.people._db() as db:
        w.people._mail(db, "a@example.org", "notice", "One", "First")
    assert w.send_mail() == 1
    (saved,) = (tmp_path / "root/portal/mail").glob("*.eml")
    assert b"First" in saved.read_bytes() and saved.stat().st_mode & 0o077 == 0 and w.people.mails()[0]["state"] == "saved"
    got = []

    class FakeSMTP:
        def __init__(self, host, port, timeout):
            got.append(("connect", host, port))

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def starttls(self, context):
            got.append("tls")

        def login(self, user, password):
            got.append(("login", user))

        def send_message(self, m):
            if m["To"] == "bad@example.org":
                raise smtplib.SMTPRecipientsRefused({})
            got.append(("sent", m["To"], m["Reply-To"]))

    monkeypatch.setattr(smtplib, "SMTP", FakeSMTP)
    for k, v in {"HYPSO_MAIL_HOST": "smtp.example.org", "HYPSO_MAIL_FROM": "Portal <p@example.org>", "HYPSO_PORTAL_URL": "https://p.example.org",
                 "HYPSO_MAIL_USER": "me", "HYPSO_MAIL_PASSWORD": "pw", "HYPSO_MAIL_REPLY_TO": "me@ntnu.no"}.items():
        monkeypatch.setenv(k, v)
    with w.people._db() as db:
        w.people._mail(db, "b@example.org", "notice", "Two", "Second")
        w.people._mail(db, "bad@example.org", "notice", "Three", "Third")
    assert w.send_mail() == 1
    assert ("connect", "smtp.example.org", 587) in got and "tls" in got and ("login", "me") in got and ("sent", "b@example.org", "me@ntnu.no") in got
    states = {m["address"]: (m["state"], m["tries"]) for m in w.people.mails()}
    assert states["b@example.org"] == ("sent", 1) and states["bad@example.org"] == ("waiting", 1)
    assert w.send_mail() == 0                                       # tried again only after a minute


def test_through_the_server(tmp_path, monkeypatch):
    for k in mail.KEYS + ("HYPSO_MAIL_CONFIG",):
        monkeypatch.delenv(k, raising=False)
    from portal.web.serve import make_server
    (tmp_path / "catalog").mkdir()
    (tmp_path / "catalog/captures.json").write_text("{}")
    s = make_server(tmp_path / "catalog", port=0, reports=tmp_path / "root/reports", accounts=tmp_path / "a.sqlite", visitors="download", email_signin=["ntnu.no"])
    threading.Thread(target=s.serve_forever, daemon=True).start()
    a = s.portal.accounts
    me = json.loads(call(s, "GET", "/api/me")[1])
    assert me["email_signin"] == ["ntnu.no"] and me["mail"] is False and me["may"] == "download"
    assert call(s, "POST", "/api/signin/ask", {"email": "kari@gmail.com"})[0] == 400
    assert call(s, "POST", "/api/signin/ask", {"email": "kari@ntnu.no"})[0] == 200
    (m,) = queued(a, "signin")
    assert m["body"].count(f"http://localhost:{s.server_address[1]}/#/signin/") == 1     # no portal address set: this server
    status, body, cookie = call(s, "POST", "/api/signin", {"token": link(m["body"], "signin")})
    assert status == 200 and "HttpOnly" in cookie
    session = cookie.split("session=")[1].split(";")[0]
    me = json.loads(call(s, "GET", "/api/me", cookie=session)[1])
    assert me["user"]["name"] == "kari" and me["may"] == "order"
    assert json.loads(call(s, "POST", "/api/settings", {"email": "kari@ntnu.no", "email_notices": False}, cookie=session)[1]) == {"ok": True, "verified": True, "sent": False}
    assert call(s, "POST", "/api/forgot", {"who": "kari"})[0] == 200 and not queued(a, "reset")   # no password account: nothing
    assert call(s, "POST", "/api/verify", {"token": "nonsense"})[0] == 400
    s.shutdown()


def test_mail_when_a_request_has_ended(accounts):
    a = accounts
    ann, bob = member(a), member(a, "bob")
    a.set_settings(ann, {"email": "ann@example.org", "email_notices": False})        # notices off: the asked-for mail still comes
    with a._db() as db:
        db.execute("UPDATE profiles SET settings = json_set(settings, '$.email_verified', json('true')) WHERE user = ?", (ann["id"],))
    assert acc.check_request("processing", {"captures": ["venice_1 HYPSO-2"], "methods": ["ocsmart"], "reason": "r", "notify": 1})["notify"] is True
    assert "notify" not in acc.check_request("processing", {"captures": ["venice_1 HYPSO-2"], "methods": ["ocsmart"], "reason": "r"})
    with a._db() as db:
        for who, data in ((ann, {"captures": ["venice_1 HYPSO-2", "oslo_2 HYPSO-1"], "methods": ["ocsmart"], "notify": True}), (ann, {"captures": ["x_1 HYPSO-2"]}),
                          (bob, {"captures": ["y_1 HYPSO-2"], "notify": True})):
            db.execute("INSERT INTO requests (user, kind, data, status, created, changed) VALUES (?, 'processing', ?, 'running', 0, 0)", (who["id"], json.dumps(data)))
        first = db.execute("SELECT min(id) FROM requests").fetchone()[0]
    a.run_status(first, "done", "")
    (m,) = queued(a, "request ended")
    assert m["kind"] == "request ended" and m["address"] == "ann@example.org" and m["subject"] == f"HYPSO Data Portal: request {first} done"
    assert "https://portal.example.org/#/captures/venice_1" in m["body"] and "https://portal.example.org/#/captures/oslo_2" in m["body"] and "ocsmart" in m["body"]
    assert a.inbox(ann)[0]["text"].endswith("is done: its captures are processed.")                                  # the Inbox too
    a.run_status(first + 1, "done", "")                                                 # not asked for
    a.run_status(first + 2, "failed", "")                                               # asked, but no confirmed address: the Inbox only
    assert len(queued(a, "request ended")) == 1 and not queued(a, "notice") and a.inbox(bob)


def test_admin_edits_details(accounts):
    a = accounts
    member(a, "boss")
    a.set_permissions("boss", "admin".split())
    boss, ann = a.user(a.login("boss", "a long password")), member(a)
    out = a.manage(boss, "user_info", {"name": "ann", "email": "ann@example.org", "profile": {"full_name": "Ann Example", "affiliation": "NTNU"}})
    assert out["sent"] and a.profile(ann)["profile"] == {"full_name": "Ann Example", "affiliation": "NTNU"}
    s = a.profile(ann)["settings"]
    assert s["email"] == "ann@example.org" and not s["email_verified"]                  # confirmed by ann, with the mailed link
    (m,) = queued(a, "verify")
    assert m["address"] == "ann@example.org" and "boss" in m["body"]
    assert not a.manage(boss, "user_info", {"name": "ann", "email": "ann@example.org"})["sent"]       # the same: nothing mailed
    for bad, why in (({"email": ""}, "needs an e-mail"), ({"email": "nope"}, "does not look right"), ({"profile": {"website": "x"}}, "website"), ({"name": "nobody"}, "no such")):
        with pytest.raises(AccountError, match=why):
            a.manage(boss, "user_info", {"name": "ann", **bad})
    with pytest.raises(AccountError, match="only admins"):
        a.manage(ann, "user_info", {"name": "boss", "profile": {}})


def test_accounts_expire(accounts):
    a, day = accounts, 86400
    member(a, "boss")
    a.set_permissions("boss", "admin".split())
    boss = a.user(a.login("boss", "a long password"))
    ann = member(a)                                                                     # made now: a year (the default)
    expires = {u["name"]: u["expires"] for u in a.users()}
    assert expires["ann"] == a.clock() + 365 * day
    a.manage(boss, "options", {"account_days": 30})
    token = a.manage(boss, "invite", {"name": "chief", "permissions": "admin"})["token"]
    assert a.user(a.join(token, "a long password"))["role"] == "admin"
    a.manage(boss, "invite", {"name": "dan", "permissions": "view", "email": "dan@example.org"})
    expires = {u["name"]: u["expires"] for u in a.users()}
    assert expires["chief"] is None and expires["dan"] == a.clock() + 30 * day       # an admin's never, unless set
    a.set_settings(ann, {"email": "ann@example.org"})
    with a._db() as db:
        db.execute("UPDATE profiles SET settings = json_set(settings, '$.email_verified', json('true')) WHERE user = ?", (ann["id"],))
    a.manage(boss, "expiry", {"name": "ann", "expires": a.clock() + 10 * day})
    assert a.expiry_notices() == 1 and a.expiry_notices() == 0                          # told once
    (m,) = queued(a, "expiry")
    assert m["address"] == "ann@example.org" and "expires on" in m["subject"] and "expires on" in a.inbox(ann)[0]["text"]
    session = a.login("ann", "a long password")
    a.clock.now += 11 * day
    assert a.user(session) is None                                                       # expired: signed out
    with pytest.raises(AccountError, match="expired on"):
        a.login("ann", "a long password")
    a.manage(boss, "expiry", {"name": "ann", "expires": None})                          # extended: never
    assert a.user(a.login("ann", "a long password"))["name"] == "ann"
    with pytest.raises(AccountError, match="a time"):
        a.manage(boss, "expiry", {"name": "ann", "expires": "soon"})


def test_forced_password_resets(accounts):
    a = accounts
    member(a, "boss")
    a.set_permissions("boss", "admin".split())
    boss = a.user(a.login("boss", "a long password"))
    for n in ("ann", "bob", "cat"):
        member(a, n)
    a.set_permissions("cat", ["admin"])                                                 # another kind of account
    ann = a.user(a.login("ann", "a long password"))
    a.set_settings(ann, {"email": "ann@example.org"})
    with a._db() as db:
        db.execute("UPDATE profiles SET settings = json_set(settings, '$.email_verified', json('true')) WHERE user = ?", (ann["id"],))
    session = a.login("bob", "a long password")
    out = a.manage(boss, "force_reset", {"scope": "role", "role": "user", "mail": True})
    assert sorted(out["reset"]) == ["ann", "bob"] and out["mailed"] == ["ann"] and out["unmailed"] == ["bob"]
    assert a.user(session) is None
    with pytest.raises(AccountError):
        a.login("bob", "a long password")                                               # the old password is gone
    a.login("cat", "a long password")                                                   # an admin: untouched
    (m,) = queued(a, "reset")
    assert m["address"] == "ann@example.org" and a.user(a.join(link(m["body"], "join"), "another long password"))["permissions"] == ["view", "download", "order", "request", "datasets", "feature"]
    out = a.manage(boss, "force_reset", {"scope": "all"})
    assert "boss" not in out["reset"] and "cat" in out["reset"] and not out["mailed"]
    a.login("boss", "a long password")                                                  # never the admin's own
    with pytest.raises(AccountError, match="own"):
        a.manage(boss, "force_reset", {"scope": "account", "name": "boss"})
    with pytest.raises(AccountError, match="scope"):
        a.manage(boss, "force_reset", {"scope": "everyone"})


def test_sent_mail_keeps_no_links_and_masks_old_addresses(accounts):
    a = accounts
    ann = member(a)
    a.set_settings(ann, {"email": "ann@example.org", "email_notices": True})
    (m,) = queued(a, "verify")
    a.mail_done(m["id"], "sent")
    (m,) = queued(a, "verify")
    assert m["body"] == "" and m["address"] == "ann@example.org"      # the one-time link is gone once sent
    a.clock.now += (acc.MAIL_ADDRESS_DAYS + 1) * 86400
    a.purge()
    (m,) = queued(a, "verify")
    assert m["address"] == "a…@example.org" and acc.masked("") == ""


def test_requests_are_answered_where_their_kind_is():
    """Processing requests are answered on the Processing queue page, target requests on Target requests."""
    assert Accounts._answer_link("processing") == "#/queue"
    assert Accounts._answer_link("target") == "#/account/answer"
