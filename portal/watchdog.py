"""Is the portal up? ``python -m portal.watchdog``, from cron every 10 minutes, outside the server and the worker.

The server cannot report its own end, nor the worker its own. This checks both from outside: the website's ``/api/health``
through the proxy (so Caddy too), and the worker's heartbeat (``<root>/portal/worker.json``). A part that fails two checks
in a row is down; the admins are told once when something goes down and once when all is back. The mail is sent from here
directly (the mail queue is sent by the worker, which may be what is down), to the admins whose notices are on for the topic
"down"; the Inbox gets a note too when the accounts can be read. What was told is kept in ``<root>/portal/watchdog.json``.
"""
from __future__ import annotations

import argparse
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

from portal.common import config, mail, outbox

STATE = "watchdog.json"
STRIKES = 2                                                    # failed checks in a row before a part counts as down
PARTS = {"server": "the website (server or proxy)", "worker": "the worker (mail, requests, rescans)"}


def check_server(url: str, timeout: float = 20) -> str:
    """'' when /api/health answers ok, else what is wrong."""
    try:
        with urllib.request.urlopen(url.rstrip("/") + "/api/health", timeout=timeout) as r:
            body = json.loads(r.read() or b"{}")
        return "" if body.get("ok") else "unhealthy: " + ", ".join(k for k, v in body.items() if v is False)
    except urllib.error.HTTPError as error:
        return f"HTTP {error.code}"
    except (OSError, ValueError) as error:
        return f"{type(error).__name__}: {error}"


def check_worker(root: Path) -> str:
    beat = outbox.heartbeat(root)
    if not beat:
        return "no heartbeat"
    age = time.time() - float(beat.get("time", 0))
    return "" if outbox.alive(root) else f"last heartbeat {age / 60:.0f} min ago"


def _read(path: Path) -> dict:
    try:
        return json.loads(path.read_text())
    except (OSError, ValueError):
        return {}


def _write(path: Path, data: dict) -> None:
    partial = path.with_name(f".{path.name}.{os.getpid()}")
    partial.write_text(json.dumps(data, indent=1) + "\n")
    os.replace(partial, path)


def step(state: dict, problems: dict, now: float) -> tuple[dict, str]:
    """The new state and what to tell ('' for nothing), from the last state and this check's {part: problem or ''}."""
    strikes = {p: (state.get("strikes", {}).get(p, 0) + 1 if problems.get(p) else 0) for p in PARTS}
    down = {p for p, n in strikes.items() if n >= STRIKES}
    told = set(state.get("told", []))
    new = {**state, "strikes": strikes, "checked": now, "problems": {p: v for p, v in problems.items() if v}}
    stamp = time.strftime("%Y-%m-%d %H:%M", time.localtime(now))
    if down - told:
        new["told"], new["since"] = sorted(down | told), state.get("since") or now
        lines = [f"{PARTS[p]}: {problems[p]}" for p in sorted(down)]
        return new, f"The HYPSO Data Portal is down ({stamp}): " + "; ".join(lines) + "."
    if told and not down and not any(problems.values()):
        new["told"], new["since"] = [], None
        minutes = (now - (state.get("since") or now)) / 60
        return new, f"The HYPSO Data Portal is back ({stamp}): {', '.join(PARTS[p] for p in sorted(told))} working again, after about {minutes:.0f} min."
    new["told"] = sorted(told)
    return new, ""


def tell(text: str, accounts_path: Path, settings: dict | None = None) -> int:
    """Mail the admins who want this topic (directly, not through the queue) and note it in their Inbox; how many mailed."""
    from portal.web.accounts import Accounts
    accounts = Accounts(accounts_path)
    s = mail.settings() if settings is None else settings
    sent = 0
    for address in accounts.admin_addresses("down"):
        try:
            mail.send(mail.message(address, f"HYPSO Data Portal: {text[:80]}", text + "\n\n-- \nThe portal's watchdog (portal.watchdog).\n", s), s)
            sent += 1
        except mail.MailError as error:
            print(f"{time.strftime('%F %T')} mail to an admin: {error}", flush=True)
    accounts.note_admins(text, "#/admin/system")
    return sent


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--url", default=os.environ.get("HYPSO_PORTAL_LOCAL", "http://127.0.0.1:8123"),
                        help="the website as visitors reach it, through the proxy (default: $HYPSO_PORTAL_LOCAL or http://127.0.0.1:8123)")
    parser.add_argument("--accounts", type=Path, default=config.accounts())
    parser.add_argument("--reports", type=Path, default=config.reports())
    args = parser.parse_args(argv)
    root = args.reports.expanduser().parent
    path = root / "portal" / STATE
    problems = {"server": check_server(args.url), "worker": check_worker(root)}
    old = _read(path)
    state, text = step(old, problems, time.time())
    if text:
        print(f"{time.strftime('%F %T')} {text}", flush=True)
        try:
            state["mailed"] = tell(text, args.accounts.expanduser())
        except Exception as error:  # noqa: BLE001  (the accounts may be what is broken: told again at the next check)
            print(f"{time.strftime('%F %T')} could not tell the admins: {type(error).__name__}: {error}", flush=True)
            state["told"], state["since"] = old.get("told", []), old.get("since")
    _write(path, state)
    return 1 if any(problems.values()) else 0


if __name__ == "__main__":
    raise SystemExit(main())
