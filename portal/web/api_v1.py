"""The portal's API for scripts, version 1 (TODO 172): ``GET /api/v1/...``, JSON, documented in docs/API.md and as OpenAPI at
``/api/v1/openapi.json``.

Who asks: an API key (``Authorization: Bearer hyp_...``, docs/API_KEYS.md), else the website's session, else a visitor. What
they may see and download is what the same account may on the website, with the same quotas: downloads go through the
ordinary file addresses (``/files/YYYY/YYYY_MM/<capture>/<file>``) with the same header. Datasets that admins hide are left
out for everyone else (their captures stay, as on the website). Server paths are never in an answer.
"""
from __future__ import annotations

import threading
import time
from pathlib import Path
from urllib.parse import parse_qs, quote, urlencode

from portal.common.catalog import catalog_datasets, load_json
from portal.common.paths import shard

VERSION = "1.0.0"
LIMIT, MAX_LIMIT = 100, 1000                     # captures per page: default, largest
RATE = 300                                       # requests a minute per account (or per address for visitors)
SUMMARY = ("name", "satellite", "target", "time", "lon", "lat", "level", "processed", "cloud", "land", "georeferencing")
DETAIL = (*SUMMARY, "solar_zenith", "sensor_zenith", "saturated", "corrupted", "geometry_from", "map_corners")
PRODUCT = ("file", "role", "level", "grp", "method", "label", "release_label", "size", "sha256")
SORTS = {"time": lambda c: c.get("time") or "", "name": lambda c: c["name"], "cloud": lambda c: c.get("cloud") if c.get("cloud") is not None else 2}

_rate: dict = {}
_rate_lock = threading.Lock()


class Problem(Exception):
    def __init__(self, status: int, message: str, retry: int | None = None):
        super().__init__(message)
        self.status, self.retry = status, retry


def _error(h, status: int, message: str, retry: int | None = None):
    r = h.send_json({"error": message, "status": status}, status)
    if retry:
        r.headers["Retry-After"] = str(retry)
    if status == 401:
        r.headers["WWW-Authenticate"] = 'Bearer realm="HYPSO Data Portal"'
    return r


def _who(h):
    """The account asking (None: a visitor), after the key's check and the rate limit."""
    user = h.user()
    if user is None and h.key_problem:
        raise Problem(*h.key_problem, retry=900 if h.key_problem[0] == 429 else None)
    if user is None and h.require_login:
        raise Problem(401, "sign in first: send an API key (Authorization: Bearer hyp_...)")
    who, now = (f"u:{user['id']}" if user else f"a:{h.address()}"), time.monotonic()
    with _rate_lock:
        times = [t for t in _rate.get(who, ()) if now - t < 60]
        if len(times) >= RATE:
            _rate[who] = times
            raise Problem(429, f"at most {RATE} requests a minute", retry=max(1, int(60 - (now - times[0])) + 1))
        times.append(now)
        _rate[who] = times
        if len(_rate) > 10000:                                     # forget the quiet ones
            for k in [k for k, v in _rate.items() if not v or now - v[-1] > 60]:
                del _rate[k]
    return user


def _hidden(h, user) -> set:
    return h.accounts.hidden_datasets(user, catalog_datasets(h.catalog))


def _listed(dataset: str, hidden: set) -> bool:
    """A dataset named in answers: not hidden from this person, and not _library (the library's captures in no dataset)."""
    return dataset not in hidden and not dataset.startswith("_")


def _provenance(h) -> dict:
    """{capture: {field: [values]}}: how each was processed (provenance.json of the reports): AC versions and releases, processed on."""
    try:
        caps = load_json(Path(h.reports) / "provenance.json")["captures"]
    except (OSError, ValueError, KeyError):
        return {}
    return {name: c.get("values") or {} for name, c in caps.items()}


def _captures(h) -> list:
    return load_json(Path(h.catalog) / "captures.json")["captures"]


def file_url(capture: str, file: str) -> str:
    return "/files/" + "/".join(quote(p) for p in (*shard(capture), capture, *file.split("/")))


def _summary(c: dict, hidden: set) -> dict:
    return {**{k: c.get(k) for k in SUMMARY}, "datasets": [d["dataset"] for d in c.get("datasets", []) if _listed(d["dataset"], hidden)],
            "products": sorted({p["level"] + (f".{p['grp']}" if p.get("grp") else "") + (f".{p['method']}" if p.get("method") else "") for p in c.get("products", []) if p.get("role") == "data" and p.get("level")}),
            "url": f"/api/v1/captures/{quote(c['name'])}"}


def _detail(c: dict, hidden: set, downloads: bool, processing: dict | None = None) -> dict:
    products = [{**{k: p.get(k) for k in PRODUCT}, "url": file_url(c["name"], p["file"]),
                 "downloadable": downloads or p.get("role") == "overview"} for p in c.get("products", [])]
    return {**{k: c.get(k) for k in DETAIL}, "datasets": [{"dataset": d["dataset"], "matchups": d.get("matchups", 0)} for d in c.get("datasets", []) if _listed(d["dataset"], hidden)],
            "products": products, "pictures": {Path(p["file"]).stem: p["url"] for p in products if p["role"] == "overview" and p["file"].endswith(".webp")},
            "page": f"/#/capture/{quote(c['name'])}", "processing": processing or {}}


def _args(h) -> dict:
    return {k: v[-1] for k, v in parse_qs(h.query or "", keep_blank_values=True).items()}


def _number(q: dict, key: str, low=None, high=None, whole=False):
    if key not in q or q[key] == "":
        return None
    try:
        v = int(q[key]) if whole else float(q[key])
    except ValueError:
        raise Problem(400, f"{key}: a number") from None
    if (low is not None and v < low) or (high is not None and v > high):
        raise Problem(400, f"{key}: from {low} to {high}")
    return v


def _bbox(text: str):
    try:
        w, s, e, n = (float(x) for x in text.split(","))
    except ValueError:
        raise Problem(400, "bbox: west,south,east,north in degrees") from None
    if not (-180 <= w <= 180 and -180 <= e <= 180 and -90 <= s <= n <= 90):
        raise Problem(400, "bbox: west,south,east,north in degrees")
    return w, s, e, n


def _overlaps(c: dict, box) -> bool:
    """The capture's map corners (else its centre) overlap the box; a box with west > east crosses the antimeridian."""
    w, s, e, n = box
    pts = c.get("map_corners") or ([[c["lon"], c["lat"]]] if c.get("lon") is not None else [])
    if not pts:
        return False
    lons, lats = [p[0] for p in pts], [p[1] for p in pts]
    if max(lats) < s or min(lats) > n:
        return False
    lo, hi = min(lons), max(lons)
    return (hi >= w or lo <= e) if w > e else (hi >= w and lo <= e)


def _time(text: str, key: str) -> str:
    """An ISO time or day as the catalog writes it (2026-12-11T12:08:53Z): compared as text."""
    t = text.strip().replace(" ", "T").removesuffix("Z").removesuffix("+00:00")
    if not (len(t) >= 4 and t[:4].isdigit()):
        raise Problem(400, f"{key}: a time, e.g. 2026-12-01 or 2026-12-01T10:00:00Z")
    return t


def search(h, user, q: dict) -> dict:
    hidden = _hidden(h, user)
    start, end = (_time(q[k], k) if q.get(k) else None for k in ("start", "end"))
    box = _bbox(q["bbox"]) if q.get("bbox") else None
    limit, offset = _number(q, "limit", 1, MAX_LIMIT, True) or LIMIT, _number(q, "offset", 0, None, True) or 0
    max_cloud, max_land = _number(q, "max_cloud", 0, 1), _number(q, "max_land", 0, 1)
    sort = q.get("sort", "-time")
    if sort.lstrip("-") not in SORTS:
        raise Problem(400, "sort: " + ", ".join(f"{s} or -{s}" for s in SORTS))
    want = {k: [x.strip().lower() for x in q[k].split(",") if x.strip()] for k in ("satellite", "target", "dataset", "level", "method", "product", "release") if q.get(k)}
    if "processed" in q and q["processed"] not in ("true", "false"):
        raise Problem(400, "processed: true or false")
    text = q.get("q", "").strip().lower()
    ac_release = [x.strip().lower() for x in q.get("ac_release", "").split(",") if x.strip()]
    p_from, p_to = (_time(q[k], k)[:10] if q.get(k) else None for k in ("processed_from", "processed_to"))
    prov = _provenance(h) if ac_release or p_from or p_to else {}
    found = []
    for c in _captures(h):
        t = (c.get("time") or "").removesuffix("Z")
        if start and t < start or end and t[:len(end)] > end:
            continue
        if box and not _overlaps(c, box):
            continue
        if max_cloud is not None and (c.get("cloud") is None or c["cloud"] > max_cloud) or max_land is not None and (c.get("land") is None or c["land"] > max_land):
            continue
        if "processed" in q and bool(c.get("processed")) != (q["processed"] == "true"):
            continue
        if text and text not in c["name"].lower():
            continue
        if "satellite" in want and (c.get("satellite") or "").lower() not in want["satellite"]:
            continue
        if "target" in want and (c.get("target") or "").lower() not in want["target"]:
            continue
        if "dataset" in want and not {d["dataset"].lower() for d in c.get("datasets", []) if _listed(d["dataset"], hidden)} & set(want["dataset"]):
            continue
        if ac_release and not any(any(w in r.lower() for w in ac_release) for r in prov.get(c["name"], {}).get("release", [])):
            continue
        if p_from or p_to:
            days = prov.get(c["name"], {}).get("processed", [])
            if not any((not p_from or d >= p_from) and (not p_to or d[:10] <= p_to) for d in days):
                continue
        data = [p for p in c.get("products", []) if p.get("role") == "data"]
        if any(k in want for k in ("level", "method", "product", "release")):
            if not any(("level" not in want or (p.get("level") or "").lower() in want["level"]) and ("method" not in want or (p.get("method") or "").lower() in want["method"])
                       and ("product" not in want or (p.get("grp") or "").lower() in want["product"]) and ("release" not in want or (p.get("release_label") or "").lower() in want["release"]) for p in data):
                continue
        found.append(c)
    found.sort(key=SORTS[sort.lstrip("-")], reverse=sort.startswith("-"))
    page = found[offset:offset + limit]
    nxt = None
    if offset + limit < len(found):
        nxt = "/api/v1/captures?" + urlencode({**q, "offset": offset + limit, "limit": limit})
    return {"total": len(found), "offset": offset, "limit": limit, "next": nxt, "captures": [_summary(c, hidden) for c in page]}


def _may_download(h, user) -> bool:
    return h.may(user) in ("download", "order")


# ---- the routes
def v1_index(h):
    return h.send_json({"api": "HYPSO Data Portal", "version": VERSION, "docs": "/api/v1/openapi.json",
                        "endpoints": ["/api/v1/me", "/api/v1/datasets", "/api/v1/captures", "/api/v1/captures/{name}", "/api/v1/openapi.json"]})


def v1_me(h):
    try:
        user = _who(h)
    except Problem as p:
        return _error(h, p.status, str(p), p.retry)
    if user is None:
        return h.send_json({"user": None, "may": h.may(None), "signed_in": False})
    keys = [{k: x[k] for k in ("id", "label", "created", "expires", "last_used", "state")} for x in h.accounts.api_keys(user["name"]) if x["state"] == "valid"]
    return h.send_json({"user": user["name"], "signed_in": True, "by": "API key" if user.get("key") else "session", "key": user.get("key"),
                        "permissions": user["permissions"], "may": h.may(user), "allowance": h.usage.allowance(user), "keys": keys})


def v1_datasets(h):
    try:
        user = _who(h)
    except Problem as p:
        return _error(h, p.status, str(p), p.retry)
    hidden = _hidden(h, user)
    sets = load_json(Path(h.catalog) / "datasets.json")["datasets"]
    keep = ("name", "title", "description", "captures", "matchups", "first", "last", "profile")
    return h.send_json({"datasets": [{**{k: d.get(k) for k in keep}, "captures_url": f"/api/v1/captures?dataset={quote(d['name'])}"} for d in sets if d["name"] not in hidden]})


def v1_captures(h):
    try:
        user = _who(h)
        return h.send_json(search(h, user, _args(h)))
    except Problem as p:
        return _error(h, p.status, str(p), p.retry)


def v1_capture(h):
    try:
        user = _who(h)
    except Problem as p:
        return _error(h, p.status, str(p), p.retry)
    name = h.parts[3] if len(h.parts) == 4 else ""
    found = next((c for c in _captures(h) if c["name"] == name), None)
    if found is None:
        return _error(h, 404, f"no capture {name}")
    return h.send_json(_detail(found, _hidden(h, user), _may_download(h, user), _provenance(h).get(name)))


def v1_missing(h):
    return _error(h, 404, "no such page: see /api/v1/openapi.json")


def v1_openapi(h):
    return h.send_json(OPENAPI)


ROUTES = [("/api/v1", v1_index), ("/api/v1/", v1_index), ("/api/v1/openapi.json", v1_openapi), ("/api/v1/me", v1_me), ("/api/v1/datasets", v1_datasets),
          ("/api/v1/captures", v1_captures), ("/api/v1/captures/{name}", v1_capture), ("/api/v1/{rest:path}", v1_missing)]


def _param(name, about, kind="string", **more):
    return {"name": name, "in": "query", "required": False, "description": about, "schema": {"type": kind, **more}}


_ERRORS = {"400": {"description": "A wrong parameter", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Error"}}}},
           "401": {"description": "A key that is not valid, or none where the portal needs one"},
           "429": {"description": "Too many requests or wrong keys: wait the seconds of Retry-After"}}
OPENAPI = {
    "openapi": "3.1.0",
    "info": {"title": "HYPSO Data Portal API", "version": VERSION,
             "description": "Search the portal's catalog of HYPSO captures and download their files. Authenticate with an API key: "
                            "`Authorization: Bearer hyp_<id>_<secret>`. Downloads use the file URLs given in a capture's products, with the "
                            "same header, and count towards the account's quota. See docs/API.md in the portal's repository."},
    "components": {"securitySchemes": {"apiKey": {"type": "http", "scheme": "bearer", "description": "hyp_<id>_<secret>"}},
                   "schemas": {"Error": {"type": "object", "properties": {"error": {"type": "string"}, "status": {"type": "integer"}}}}},
    "security": [{"apiKey": []}, {}],
    "paths": {
        "/api/v1/me": {"get": {"summary": "Who the key stands for: permissions, quota, valid keys", "responses": {"200": {"description": "The account"}, **_ERRORS}}},
        "/api/v1/datasets": {"get": {"summary": "The datasets of the catalog", "responses": {"200": {"description": "{datasets: [...]}"}, **_ERRORS}}},
        "/api/v1/captures": {"get": {"summary": "Search captures, newest first", "parameters": [
            _param("start", "From this time (ISO 8601, e.g. 2026-12-01 or 2026-12-01T10:00:00Z)"), _param("end", "Up to this time or day (inclusive)"),
            _param("bbox", "west,south,east,north in degrees: captures whose map overlaps it"), _param("satellite", "HYPSO-1 or HYPSO-2 (several: comma-separated)"),
            _param("target", "Target names, comma-separated"), _param("dataset", "Dataset names, comma-separated"), _param("q", "Text in the capture's name"),
            _param("processed", "true or false", "boolean"), _param("level", "A product level the capture has: L1A, L1B, L1C, L2A, L2B"),
            _param("method", "Atmospheric correction: ocsmart, machi, dps, srem, polymer, acolite, toybox"), _param("product", "Product group: RRS, RHOS, IOP, BGC, LANDVI, AUX"),
            _param("release", "Calibration release label, e.g. v31v2spec"), _param("max_cloud", "Largest cloud fraction, 0 to 1", "number"),
            _param("max_land", "Largest land fraction, 0 to 1", "number"),
            _param("ac_release", "AC release tag, e.g. OC-SMART 2026.11 or POLYMER (text in the tag; several: comma-separated)"),
            _param("processed_from", "Processed here on or after this day"), _param("processed_to", "Processed here on or before this day"), _param("sort", "time, name or cloud; a leading - for descending (default -time)"),
            _param("limit", f"Captures per page, 1 to {MAX_LIMIT} (default {LIMIT})", "integer"), _param("offset", "Captures to skip (see next)", "integer")],
            "responses": {"200": {"description": "{total, offset, limit, next, captures: [...]}; next is the URL of the next page or null"}, **_ERRORS}}},
        "/api/v1/captures/{name}": {"get": {"summary": "One capture: metadata, products with download URLs and SHA-256, pictures",
                                            "parameters": [{"name": "name", "in": "path", "required": True, "schema": {"type": "string"}}],
                                            "responses": {"200": {"description": "The capture"}, "404": {"description": "No such capture"}, **_ERRORS}}},
        "/files/{year}/{year_month}/{name}/{file}": {"get": {"summary": "Download a file (from a product's url). Supports Range; counts towards the quota",
                                                             "responses": {"200": {"description": "The file"}, "206": {"description": "Part of it"}, "402": {"description": "Over the download quota"},
                                                                           "403": {"description": "The account may view but not download"}, **_ERRORS}}},
    },
}
