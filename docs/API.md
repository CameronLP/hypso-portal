# The portal's API, version 1 (TODO 172)

For people who search and download HYPSO captures with scripts. Everything is `GET`, answers are JSON, and the machine-readable
description is at `/api/v1/openapi.json` (OpenAPI 3.1: load it in any OpenAPI viewer or client generator).

## Authentication

Send your API key in a header with every request:

    Authorization: Bearer hyp_<id>_<secret>

(`X-API-Key: hyp_...` also works.) An admin gives you the key (docs/API_KEYS.md). It acts as your account: what you may see and
download, and your download quota, are those of the account. Never put the key in a URL, a repository or a shared notebook; keep
it in an environment variable or a file only you can read. Without a key you are a visitor (only where the portal lets visitors
look around).

## Endpoints

| Path | What |
|---|---|
| `/api/v1/me` | Who the key stands for: permissions, quota (allowance), your valid keys |
| `/api/v1/datasets` | The catalog's datasets, each with a link to its captures |
| `/api/v1/captures` | Search, newest first, a page at a time |
| `/api/v1/captures/{name}` | One capture: metadata, its files (products) with download URL, size and SHA-256, its pictures |
| `/files/YYYY/YYYY_MM/{name}/{file}` | A file: the `url` of a product. Supports `Range` (resume); counts towards your quota |

### Search parameters (`/api/v1/captures`)

All optional; lists are comma-separated, names in any capitals.

| Parameter | Example | Meaning |
|---|---|---|
| `start`, `end` | `2026-11-01`, `2026-12-01T12:00:00Z` | Capture time from, up to (a day includes all of it) |
| `bbox` | `10,44,14,47` | west,south,east,north in degrees: captures whose map overlaps it (west > east crosses 180°) |
| `satellite` | `HYPSO-2` | |
| `target`, `dataset` | `venice`, `aoc_matchups` | |
| `q` | `erie` | Text in the capture's name |
| `processed` | `true` | Processed here (has products) or not |
| `level`, `method`, `product`, `release` | `L2A`, `ocsmart`, `RRS`, `v31v2spec` | Has a file with all of these (level L1A to L2B; method ocsmart, machi, dps, polymer, acolite, toybox; product group RRS, RHOS, IOP, BGC, AUX; calibration release) |
| `max_cloud`, `max_land` | `0.3` | Largest cloud or land fraction (0 to 1) |
| `ac_release` | `OC-SMART 2026.11` | Text in an AC release tag of the capture's products (several: comma-separated) |
| `processed_from`, `processed_to` | `2026-12-01` | Processed here on or after, on or before these days |
| `sort` | `-time` | `time`, `name` or `cloud`; a leading `-` for descending |
| `limit`, `offset` | `100`, `0` | Page size (1 to 1000, default 100) and start |

The answer: `{"total", "offset", "limit", "next", "captures": [...]}`. `next` is the URL of the next page, or `null` on the last.

A capture's answer also has `processing`: how it was processed (AC versions and release tags, calibration files, `processed` days).

### Errors

Every error is JSON, `{"error": "what is wrong", "status": 400}`:

| Status | When |
|---|---|
| 400 | A wrong parameter (the message says which) |
| 401 | A key that is wrong, expired or revoked (or none, where the portal needs one) |
| 402 | A download over your quota |
| 403 | Your account may view but not download |
| 404 | No such capture, file or page |
| 429 | More than 300 requests a minute, or too many wrong keys: wait the seconds of `Retry-After` |

## Examples

With curl:

    export HYPSO_API_KEY=hyp_...        # from your admin
    P=https://portal.example.org         # the portal's address
    curl -H "Authorization: Bearer $HYPSO_API_KEY" "$P/api/v1/captures?target=venice&level=L2A&method=ocsmart&start=2026-11-01"
    curl -H "Authorization: Bearer $HYPSO_API_KEY" "$P/api/v1/captures/venice_2026-12-01T10-00-00Z"
    curl -C - -OJ -H "Authorization: Bearer $HYPSO_API_KEY" "$P/files/2026/2026_12/venice_2026-12-01T10-00-00Z/HYPSO2_HSI....nc"

With the client in this repository (`clients/hypso_api.py`, standard library only; copy the file anywhere):

    from hypso_api import Portal
    p = Portal("https://portal.example.org")              # the key from HYPSO_API_KEY
    for c in p.search(target="venice", level="L2A", method="ocsmart", start="2026-11-01"):
        for f in p.capture(c["name"])["products"]:
            if f["level"] == "L2A" and f["method"] == "ocsmart":
                p.download(f, "downloads/")                # resumes, checks the SHA-256

    python clients/hypso_api.py search target=venice level=L2A
    python clients/hypso_api.py download venice_2026-12-01T10-00-00Z --level L2A --method ocsmart --to downloads/

## Versions

The path carries the major version. Within `v1`, fields and parameters are only added, never renamed or removed; a change
that breaks scripts comes as `/api/v2/` beside it. `/api/v1/openapi.json` gives the exact version.

## Not in the API yet

Ordering, processing requests and datasets of users are on the website only (their actions are POSTs that only the site's
own pages may send). They will come to the API when the portal's accounts are mature (TODO 171, 172).
