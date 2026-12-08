"""Caddy in front of the portal (re-architecture step 5): ``python -m portal.caddy run`` writes the Caddyfile and starts Caddy.

Caddy sends the site's own files (``site/``: the page, app.js and its modules in js/, style.css, vendor/) itself, passes everything else to the portal
server (started with ``--behind-caddy``), and sends the files that the server has checked (catalog, reports, pictures, data
files) when the server's answer says where they are (``X-Accel-Redirect: /_internal/<folder>/<path>``): ranges, ETag, 304 and
gzip come from Caddy's file server. Caddy only ever sends from the folders named here, never the accounts; ``/_internal/``
from outside is a 404. The security headers are the server's own (``portal.common.security``), on every answer.

Plain HTTP on this machine by default (``--listen 127.0.0.1:8123``, the ssh tunnel stays); ``--https NAME`` for a server that
others reach by name (a certificate from Let's Encrypt when the name is public, or ``--cert`` and ``--key`` from the IT
department). Caddy's admin interface is a socket in ``<root>/portal/`` (not a port that every user of the machine can reach).
"""
from __future__ import annotations

import argparse
import os
import shutil
import signal
import subprocess
import sys
import time
from pathlib import Path

from portal.common import config, security
from portal.web.serve import OPEN, OPEN_FOLDERS, SITE, inner_folders

HERE = Path(__file__).resolve().parents[2]


def caddy_binary() -> str | None:
    """$HYPSO_CADDY, else caddy on the PATH, else hypso-prod's bin/caddy."""
    for c in (os.environ.get("HYPSO_CADDY"), shutil.which("caddy"), str(config.tree() / "bin" / "caddy")):
        if c and Path(c).is_file() and os.access(c, os.X_OK):
            return c
    return None


def quoted(value: str) -> str:
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def caddyfile(listen: str = "127.0.0.1:8123", upstream: str = "127.0.0.1:8124", https: str = "", cert: str = "", key: str = "",
              root: Path | None = None, catalog: Path | None = None, reports: Path | None = None) -> str:
    root = Path(root or config.root()).expanduser()
    catalog, reports = Path(catalog or root / "catalog").expanduser(), Path(reports or root / "reports").expanduser()
    host, _, port = listen.rpartition(":")
    lines = ["{", f"\tadmin unix/{root / 'portal' / 'caddy-admin.sock'}", "\tpersist_config off"]
    if not https:
        lines.append("\tauto_https off")
    lines += ["}", ""]
    if https:
        lines.append(f"{https}{':' + port if port and port != '443' else ''} {{")
        if cert:
            lines.append(f"\ttls {quoted(str(Path(cert).expanduser()))} {quoted(str(Path(key).expanduser()))}")
    else:
        lines.append(f"http://:{port} {{")
    if host:
        lines.append(f"\tbind {host.strip('[]')}")
    lines += ["\tencode zstd gzip", "\theader {", "\t\t-Server"]
    lines += [f"\t\t>{name} {quoted(value)}" for name, value in security.HEADERS]      # deferred: also over what the server sent
    lines += ["\t}", "", "\thandle /_internal/* {", "\t\trespond 404", "\t}", ""]
    site = " ".join(["/"] + [f"/{f}" for f in OPEN] + [f"/{d}/*" for d in OPEN_FOLDERS])
    lines += [f"\t@site path {site}", "\thandle @site {", f"\t\troot * {quoted(str(SITE))}",
              "\t\t@vendor path /vendor/*", "\t\theader @vendor Cache-Control max-age=3600",
              "\t\theader Cache-Control no-cache", "\t\tfile_server", "\t}", ""]
    lines += ["\thandle {", f"\t\treverse_proxy {upstream} {{"]
    for name, folder in inner_folders(catalog, reports):
        lines += [f"\t\t\t@{name} header X-Accel-Redirect /_internal/{name}/*", f"\t\t\thandle_response @{name} {{",
                  f"\t\t\t\troot * {quoted(str(folder))}", "\t\t\t\trewrite * {rp.header.X-Accel-Redirect}",
                  f"\t\t\t\turi strip_prefix /_internal/{name}", "\t\t\t\tcopy_response_headers {",
                  "\t\t\t\t\tinclude Cache-Control Content-Disposition", "\t\t\t\t}", "\t\t\t\tfile_server", "\t\t\t}"]
    lines += ["\t\t}", "\t}", "}", ""]
    return "\n".join(lines)


def paths(root: Path) -> tuple[Path, Path]:
    folder = root / "portal"
    return folder / "Caddyfile", folder / "caddy.pid"


def running(pid_path: Path) -> int | None:
    try:
        pid = int(pid_path.read_text().split()[0])
        cmdline = Path(f"/proc/{pid}/cmdline").read_bytes()
    except (OSError, ValueError, IndexError):
        return None
    return pid if b"caddy" in cmdline and str(pid_path).encode() in cmdline else None


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("command", choices=("file", "run", "stop", "status"), help="file: print the Caddyfile; run: write it and start Caddy (in the foreground; nohup setsid for the background); stop; status")
    parser.add_argument("--listen", default=os.environ.get("HYPSO_CADDY_LISTEN") or "127.0.0.1:8123", help="where people come in (default 127.0.0.1:8123, or $HYPSO_CADDY_LISTEN; :443 with --https)")
    parser.add_argument("--upstream", default=os.environ.get("HYPSO_CADDY_UPSTREAM") or "127.0.0.1:8124", help="the portal server, started with --behind-caddy (default 127.0.0.1:8124)")
    parser.add_argument("--https", default="", metavar="NAME", help="the server's name, for https")
    parser.add_argument("--cert", default="", help="with --https: a certificate file (else Caddy asks Let's Encrypt, which needs the name public)")
    parser.add_argument("--key", default="")
    args = parser.parse_args(argv)
    if bool(args.cert) != bool(args.key):
        parser.error("--cert and --key go together")
    root = config.root()
    conf, pid_path = paths(root)
    if args.command == "file":
        print(caddyfile(args.listen, args.upstream, args.https, args.cert, args.key, root), end="")
        return 0
    if args.command == "status":
        pid = running(pid_path)
        print(f"Caddy running, pid {pid}" if pid else "Caddy not running")
        return 0 if pid else 1
    if args.command == "stop":
        pid = running(pid_path)
        if not pid:
            print("Caddy not running", file=sys.stderr)
            return 1
        os.kill(pid, signal.SIGTERM)
        for _ in range(75):
            if running(pid_path) != pid:
                print(f"stopped Caddy (pid {pid})")
                return 0
            time.sleep(0.2)
        print(f"Caddy (pid {pid}) has not ended", file=sys.stderr)
        return 1
    caddy = caddy_binary()
    if not caddy:
        print("no caddy: put it on the PATH, in hypso-prod's bin/, or name it in $HYPSO_CADDY (https://caddyserver.com/download)", file=sys.stderr)
        return 1
    if running(pid_path):
        print(f"Caddy already runs (pid {running(pid_path)}): python -m portal.caddy stop", file=sys.stderr)
        return 1
    conf.parent.mkdir(parents=True, exist_ok=True)
    conf.write_text(caddyfile(args.listen, args.upstream, args.https, args.cert, args.key, root))
    check = subprocess.run([caddy, "validate", "--config", str(conf), "--adapter", "caddyfile"], capture_output=True, text=True)
    if check.returncode:
        print(check.stderr[-2000:], file=sys.stderr)
        return 1
    os.execv(caddy, [caddy, "run", "--config", str(conf), "--adapter", "caddyfile", "--pidfile", str(pid_path)])


if __name__ == "__main__":
    raise SystemExit(main())
