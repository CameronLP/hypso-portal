"""The security headers of every answer, and the content security policy that the static copies carry as a meta tag.

The policy lets the page run only its own scripts (no inline scripts, no eval), so a value that ``esc()`` missed in the
page cannot run code. Styles may be inline (the page sets ``style`` attributes). MapLibre needs ``blob:`` workers. The
base maps are the only other places the browser may load from: keep ``TILES`` in step with ``BASES`` in ``site/app.js``
(``tests/test_security.py`` checks), and ``DEM`` with ``DEM_TILES`` (the terrain and hillshade, off unless chosen). The gallery's radio, when someone switches it on, asks Radio Browser's API (``RADIO``)
and plays streams from any https address (``media-src``).
"""
from __future__ import annotations

RADIO = ("https://*.api.radio-browser.info",)   # the gallery's radio (off unless chosen): its stations stream from anywhere, over https only
TILES = ("https://tile.openstreetmap.org", "https://a.tile.opentopomap.org", "https://b.tile.opentopomap.org",
         "https://c.tile.opentopomap.org", "https://gibs.earthdata.nasa.gov")
DEM = ("https://elevation-tiles-prod.s3.amazonaws.com",)   # the terrain tiles (AWS Terrain Tiles; to be self-hosted, TODO 119)


def policy(meta: bool = False) -> str:
    tiles = " ".join(TILES + DEM)
    rules = ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", f"img-src 'self' data: blob: {tiles}",
             f"connect-src 'self' blob: {tiles} {' '.join(RADIO)}", "media-src 'self' https:", "worker-src 'self' blob:", "child-src 'self' blob:", "font-src 'self'",
             "object-src 'none'", "base-uri 'self'", "form-action 'self'"]
    if not meta:                                 # not allowed in a meta tag
        rules.append("frame-ancestors 'none'")
    return "; ".join(rules)


HEADERS = (("Content-Security-Policy", policy()), ("X-Content-Type-Options", "nosniff"), ("X-Frame-Options", "DENY"),
           ("Referrer-Policy", "strict-origin-when-cross-origin"),       # the tile servers ask for the site in the Referer
           ("Cross-Origin-Opener-Policy", "same-origin"), ("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)"))
