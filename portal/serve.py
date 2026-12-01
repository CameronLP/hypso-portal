"""Serve the website: ``python -m portal.serve --catalog ~/HYPSO/catalog``.

Routes: ``/`` the site; ``/catalog/<file>.json`` the catalog's JSON; ``/files/<dataset>/<capture>/<file>`` a file that
the catalog lists for that capture; ``/reports/<dataset>/<capture>/<file>`` its analysis (``page.json``
and figures, made by ``python -m portal.reports``); ``/reports/available.json`` which
captures have a report. Nothing else on the disk can be reached: the file's place comes from the catalog,
never from the address. Only this machine can connect unless ``--host`` says otherwise.
"""
from __future__ import annotations

import argparse
import json
import mimetypes
import re
import sqlite3
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from portal.reports import MARKER, report_dir

SITE = Path(__file__).resolve().parents[1] / "site"
CATALOG_FILES = ("captures.json", "datasets.json", "footprints.json")
REPORT_FILES = ("places.json", "sites.json", "facts.json")
mimetypes.add_type("image/webp", ".webp")


def find_file(catalog: Path, dataset: str, capture: str, name: str) -> Path | None:
    """Where a listed file is; None when the catalog does not list it for this dataset's capture."""
    with sqlite3.connect(f"file:{catalog / 'catalog.sqlite'}?mode=ro", uri=True) as db:
        row = db.execute("SELECT p.folder FROM products p JOIN dataset_captures d ON d.folder = p.folder "
                         "WHERE d.dataset = ? AND d.capture = ? AND p.file = ?", (dataset, capture, name)).fetchone()
    db.close()
    if row is None:
        return None
    path = Path(row[0]) / name
    return path if path.is_file() else None


def find_report(catalog: Path, reports: Path, dataset: str, capture: str, name: str) -> Path | None:
    """A file of the analysis of a catalogued capture."""
    db = sqlite3.connect(f"file:{catalog / 'catalog.sqlite'}?mode=ro", uri=True)
    row = db.execute("SELECT folder FROM dataset_captures WHERE dataset = ? AND capture = ?", (dataset, capture)).fetchone()
    db.close()
    base = row and report_dir(reports, row[0], capture)
    if not base:
        return None
    path = (base / name).resolve()
    return path if path.is_relative_to(base.resolve()) and path.is_file() else None


def available_reports(catalog: Path, reports: Path) -> list[str]:
    """``dataset/capture`` of every catalogued capture that has a report."""
    db = sqlite3.connect(f"file:{catalog / 'catalog.sqlite'}?mode=ro", uri=True)
    rows = db.execute("SELECT dataset, capture, folder FROM dataset_captures ORDER BY dataset, capture").fetchall()
    db.close()
    made = {p.parent for p in reports.glob(f"*/*/{MARKER}")}
    return [f"{d}/{c}" for d, c, folder in rows if report_dir(reports, folder, c) in made]


class Handler(SimpleHTTPRequestHandler):
    catalog: Path
    reports: Path
    protocol_version = "HTTP/1.1"

    def do_HEAD(self):
        self.respond(body=False)

    def do_GET(self):
        self.respond(body=True)

    def respond(self, body: bool):
        parts = [unquote(p) for p in urlsplit(self.path).path.split("/") if p]
        path = None
        if parts[:1] == ["catalog"] and len(parts) == 2 and parts[1] in CATALOG_FILES:
            path = self.catalog / parts[1]
        elif parts[:1] == ["files"] and len(parts) >= 4:
            path = find_file(self.catalog, parts[1], parts[2], "/".join(parts[3:]))
        elif parts == ["reports", "available.json"]:
            self.send_json(available_reports(self.catalog, self.reports), body)
            return
        elif len(parts) == 2 and parts[0] == "reports" and parts[1] in REPORT_FILES:
            path = self.reports / parts[1]
        elif parts[:1] == ["reports"] and len(parts) >= 4:
            path = find_report(self.catalog, self.reports, parts[1], parts[2], "/".join(parts[3:]))
        elif not parts:
            path = SITE / "index.html"
        elif parts[0] not in ("catalog", "files", "reports") and ".." not in parts:
            path = (SITE / Path(*parts)).resolve()
            path = path if path.is_relative_to(SITE) else None
        if path is None or not path.is_file():
            self.send_error(404)
            return
        size = path.stat().st_size
        start, end, status = 0, size - 1, 200
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", ""))
        if match and (match[1] or match[2]):                       # downloads can go on after an interruption
            start = int(match[1]) if match[1] else max(0, size - int(match[2]))
            end = min(int(match[2]), size - 1) if match[1] and match[2] else size - 1
            status = 206
            if start > end:
                self.send_error(416)
                return
        self.send_response(status)
        self.send_header("Content-Type", mimetypes.guess_type(path.name)[0] or "application/octet-stream")
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "max-age=3600" if "vendor" in parts or path.suffix in (".webp", ".png") else "no-cache")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        if path.suffix == ".nc":
            self.send_header("Content-Disposition", f'attachment; filename="{path.name}"')
        self.end_headers()
        if not body:
            return
        with open(path, "rb") as f:
            f.seek(start)
            left = end - start + 1
            while left > 0 and (block := f.read(min(left, 1 << 20))):
                self.wfile.write(block)
                left -= len(block)

    def send_json(self, value, body: bool):
        data = json.dumps(value).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if body:
            self.wfile.write(data)

    def log_message(self, *args):
        pass


def make_server(catalog: Path, host: str = "127.0.0.1", port: int = 8123, reports: Path = Path("~/HYPSO/reports")) -> ThreadingHTTPServer:
    handler = type("CatalogHandler", (Handler,), {"catalog": Path(catalog).expanduser(), "reports": Path(reports).expanduser()})
    return ThreadingHTTPServer((host, port), handler)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=Path("~/HYPSO/catalog"))
    parser.add_argument("--reports", type=Path, default=Path("~/HYPSO/reports"))
    parser.add_argument("--host", default="127.0.0.1", help="default: this machine only")
    parser.add_argument("--port", type=int, default=8123)
    args = parser.parse_args(argv)
    server = make_server(args.catalog, args.host, args.port, args.reports)
    print(f"http://{args.host}:{args.port}  (catalog {args.catalog.expanduser()}; Ctrl+C stops)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
