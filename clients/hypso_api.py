"""A small client of the HYPSO Data Portal's API (docs/API.md), standard library only: copy this file anywhere.

    from hypso_api import Portal
    p = Portal("https://portal.example.org")          # the key from the environment variable HYPSO_API_KEY
    for c in p.search(target="venice", level="L2A"):
        print(c["name"])

    python hypso_api.py [--portal URL] me
    python hypso_api.py search target=venice level=L2A start=2026-11-01
    python hypso_api.py download CAPTURE [--level L2A] [--method ocsmart] [--to DIR]

The key is sent in a header, never in the URL. Downloads resume where they broke off and are checked against the SHA-256
the portal lists.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import time
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen


class PortalError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(f"{status}: {message}")
        self.status = status


class Portal:
    def __init__(self, url: str | None = None, key: str | None = None, tries: int = 5):
        self.url = (url or os.environ.get("HYPSO_PORTAL", "")).rstrip("/")
        self.key = key or os.environ.get("HYPSO_API_KEY")
        self.tries = tries
        if not self.url:
            raise ValueError("the portal's address: Portal(url) or HYPSO_PORTAL")

    def _open(self, path: str, headers: dict | None = None):
        req = Request(self.url + path, headers={**({"Authorization": f"Bearer {self.key}"} if self.key else {}), **(headers or {})})
        for attempt in range(self.tries):
            try:
                return urlopen(req, timeout=60)
            except HTTPError as error:
                if error.code == 429 and attempt + 1 < self.tries:            # too many requests: wait as told
                    time.sleep(int(error.headers.get("Retry-After") or 5))
                    continue
                try:
                    message = json.loads(error.read()).get("error", error.reason)
                except ValueError:
                    message = error.reason
                raise PortalError(error.code, message) from None
        raise PortalError(429, "too many requests")

    def get(self, path: str, **params) -> dict:
        query = urlencode({k: v for k, v in params.items() if v is not None})
        with self._open(path + ("?" + query if query else "")) as r:
            return json.load(r)

    def me(self) -> dict:
        return self.get("/api/v1/me")

    def datasets(self) -> list[dict]:
        return self.get("/api/v1/datasets")["datasets"]

    def search(self, **params):
        """Every capture that matches (docs/API.md, Search parameters), page after page."""
        page = self.get("/api/v1/captures", **params)
        while True:
            yield from page["captures"]
            if not page["next"]:
                return
            page = self.get(page["next"])

    def capture(self, name: str) -> dict:
        return self.get("/api/v1/captures/" + quote(name))

    def download(self, product: dict, folder: str | Path = ".") -> Path:
        """A product of capture(): into the folder, resumed if part of it is there, checked against its SHA-256."""
        target = Path(folder) / Path(product["file"]).name
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists() and target.stat().st_size == product.get("size") and _sha256(target) == product.get("sha256"):
            return target
        part = target.with_name(target.name + ".part")
        have = part.stat().st_size if part.exists() else 0
        with self._open(product["url"], {"Range": f"bytes={have}-"} if have else {}) as r, open(part, "ab" if have and r.status == 206 else "wb") as out:
            while block := r.read(1 << 20):
                out.write(block)
        if product.get("sha256") and _sha256(part) != product["sha256"]:
            part.unlink()
            raise PortalError(0, f"{target.name}: the SHA-256 does not match; downloaded again it should")
        part.replace(target)
        return target


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while block := f.read(1 << 20):
            h.update(block)
    return h.hexdigest()


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--portal", help="the portal's address (default: HYPSO_PORTAL)")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("me")
    sub.add_parser("datasets")
    p = sub.add_parser("search", help="search parameters as name=value")
    p.add_argument("params", nargs="*")
    p = sub.add_parser("download", help="files of a capture")
    p.add_argument("capture")
    p.add_argument("--level")
    p.add_argument("--method")
    p.add_argument("--product", help="product group: RRS, RHOS, IOP, BGC, AUX")
    p.add_argument("--to", default=".")
    args = parser.parse_args(argv)
    try:
        portal = Portal(args.portal)
        if args.command == "me":
            print(json.dumps(portal.me(), indent=1))
        elif args.command == "datasets":
            for d in portal.datasets():
                print(f"{d['name']:30} {d.get('captures') or 0:6} {d.get('title') or ''}")
        elif args.command == "search":
            params = dict(x.split("=", 1) for x in args.params)
            for c in portal.search(**params):
                print(f"{c['name']:50} {c['satellite']:8} {c['level'] or '':4} cloud {c['cloud'] if c['cloud'] is not None else '-'}")
        else:
            want = {"level": args.level, "method": args.method, "grp": args.product}
            for f in portal.capture(args.capture)["products"]:
                if f["role"] == "data" and all(v is None or (f.get(k) or "").lower() == v.lower() for k, v in want.items()):
                    print(portal.download(f, args.to))
    except (PortalError, ValueError) as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
