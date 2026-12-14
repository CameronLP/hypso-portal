"""E-mail from the portal: the settings, and sending one message. The accounts put messages in a queue (``mails`` in the
accounts database); the worker sends them (``portal.worker``), so a slow mail server never holds up a page.

Settings, from the environment, or from a file named by ``HYPSO_MAIL_CONFIG`` with ``KEY=VALUE`` lines (it must be readable by
its owner only, since it holds the password; never put it into a repository):

``HYPSO_PORTAL_URL``     the portal's address as people reach it, for the links in the mail (https://...)
``HYPSO_MAIL_HOST``      the SMTP server; without it nothing is sent and each message is saved as a file instead
``HYPSO_MAIL_PORT``      default 587 (465 with ssl, 25 with none)
``HYPSO_MAIL_SECURITY``  starttls (default), ssl, or none (only for a relay inside the same network)
``HYPSO_MAIL_USER``      and ``HYPSO_MAIL_PASSWORD``: if the server asks for a login
``HYPSO_MAIL_FROM``      the sender, e.g. "HYPSO Data Portal <hypso-portal@example.org>"
``HYPSO_MAIL_REPLY_TO``  optional: where answers go

A message is sent only when both the server and the portal's address are set: the links in a mail come from that setting,
never from the address a visitor's browser used.
"""
from __future__ import annotations

import os
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from pathlib import Path

KEYS = ("HYPSO_PORTAL_URL", "HYPSO_MAIL_HOST", "HYPSO_MAIL_PORT", "HYPSO_MAIL_SECURITY", "HYPSO_MAIL_USER", "HYPSO_MAIL_PASSWORD",
        "HYPSO_MAIL_FROM", "HYPSO_MAIL_REPLY_TO")
PORTS = {"starttls": 587, "ssl": 465, "none": 25}
TIMEOUT = 30


class MailError(Exception):
    """The settings are wrong, or the message could not be sent."""


def settings(environ=None) -> dict:
    """The settings: the file's, then the environment's on top."""
    env = os.environ if environ is None else environ
    out = {}
    path = env.get("HYPSO_MAIL_CONFIG")
    if path:
        p = Path(path).expanduser()
        try:
            if p.stat().st_mode & 0o077:
                raise MailError(f"{p} can be read by others: chmod 600 it")
            for line in p.read_text().splitlines():
                key, eq, value = line.strip().partition("=")
                if eq and key.strip() in KEYS and not line.lstrip().startswith("#"):
                    out[key.strip()] = value.strip().strip('"').strip("'")
        except OSError as error:
            raise MailError(f"{p}: {error}") from error
    out.update({k: env[k] for k in KEYS if env.get(k)})
    security = out.get("HYPSO_MAIL_SECURITY", "starttls").lower()
    if security not in PORTS:
        raise MailError("HYPSO_MAIL_SECURITY: starttls, ssl or none")
    out["HYPSO_MAIL_SECURITY"] = security
    out["HYPSO_MAIL_PORT"] = int(out.get("HYPSO_MAIL_PORT") or PORTS[security])
    return out


def site_url(s: dict | None = None) -> str:
    s = settings() if s is None else s
    return s.get("HYPSO_PORTAL_URL", "").rstrip("/")


def configured(s: dict | None = None) -> bool:
    """Mail is really sent (else saved as files)."""
    s = settings() if s is None else s
    return bool(s.get("HYPSO_MAIL_HOST") and site_url(s) and s.get("HYPSO_MAIL_FROM"))


def message(to: str, subject: str, body: str, s: dict | None = None) -> EmailMessage:
    """One plain-text message. Header values with line breaks are refused by the policy (no header injection)."""
    s = settings() if s is None else s
    m = EmailMessage()
    sender = s.get("HYPSO_MAIL_FROM") or "HYPSO Data Portal <portal@localhost>"
    m["From"], m["To"], m["Subject"] = sender, to, subject
    m["Date"], m["Message-ID"] = formatdate(localtime=True), make_msgid(domain=sender.rsplit("@", 1)[-1].strip("> ") or "localhost")
    m["Auto-Submitted"] = "auto-generated"                  # no automatic answers (holidays) back to the portal
    if s.get("HYPSO_MAIL_REPLY_TO"):
        m["Reply-To"] = s["HYPSO_MAIL_REPLY_TO"]
    m.set_content(body)
    return m


def send(m: EmailMessage, s: dict | None = None) -> None:
    s = settings() if s is None else s
    host, port, security = s.get("HYPSO_MAIL_HOST"), s["HYPSO_MAIL_PORT"], s["HYPSO_MAIL_SECURITY"]
    if not host:
        raise MailError("no HYPSO_MAIL_HOST")
    try:
        context = ssl.create_default_context()
        server = smtplib.SMTP_SSL(host, port, timeout=TIMEOUT, context=context) if security == "ssl" else smtplib.SMTP(host, port, timeout=TIMEOUT)
        with server:
            if security == "starttls":
                server.starttls(context=context)
            if s.get("HYPSO_MAIL_USER"):
                server.login(s["HYPSO_MAIL_USER"], s.get("HYPSO_MAIL_PASSWORD", ""))
            server.send_message(m)
    except (OSError, smtplib.SMTPException) as error:
        raise MailError(f"{type(error).__name__}: {error}") from error


def save(m: EmailMessage, folder: Path, name: str) -> Path:
    """Not sent: kept as a file that only the owner can read, for the admin (and for tests)."""
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    path = folder / f"{name}.eml"
    path.write_bytes(bytes(m))
    os.chmod(path, 0o600)
    return path


def check(to: str, s: dict | None = None) -> str:
    """``python -m portal.mail test ADDRESS``: one test message, sent now; what happened."""
    s = settings() if s is None else s
    if not s.get("HYPSO_MAIL_HOST"):
        return "no HYPSO_MAIL_HOST: mail is saved as files, not sent"
    send(message(to, "HYPSO Data Portal: test", "This is a test message from the HYPSO Data Portal. Mail works.\n", s), s)
    return f"sent to {to} through {s['HYPSO_MAIL_HOST']}:{s['HYPSO_MAIL_PORT']} ({s['HYPSO_MAIL_SECURITY']})" + ("" if site_url(s) else "; HYPSO_PORTAL_URL is not set, so the portal's own mail stays saved as files")


def main(argv=None) -> int:
    import argparse
    parser = argparse.ArgumentParser(description="Check the portal's mail settings: python -m portal.mail test ADDRESS")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("test").add_argument("address")
    sub.add_parser("settings", help="the settings in use, without the password")
    args = parser.parse_args(argv)
    try:
        s = settings()
        if args.command == "settings":
            for k in KEYS:
                print(f"{k}={'(set)' if k == 'HYPSO_MAIL_PASSWORD' and s.get(k) else s.get(k, '')}")
            print(f"sending: {'yes' if configured(s) else 'no, saved as files'}")
        else:
            print(check(args.address, s))
    except MailError as error:
        print(error)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
