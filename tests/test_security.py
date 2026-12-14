import re
from pathlib import Path

from portal.common import config, security
from portal.web.serve import Handler
from tests.test_serve import get, server  # noqa: F401  (the fixture)

SITE = Path(__file__).resolve().parents[1] / "site"


def test_tiles_match_the_base_maps():
    """Every place app.js loads base-map tiles from is allowed by the policy, and nothing more."""
    js = "\n".join(p.read_text() for p in [SITE / "app.js", *sorted((SITE / "js").glob("*.js"))])
    bases = js[js.index("const BASES = {"):js.index("};", js.index("const BASES = {"))]
    hosts = set(re.findall(r"https://([a-z0-9.\-]+)/", bases))
    hosts |= {f"{k}.{rest}" for letters, rest in re.findall(r'\[((?:"[a-z]",? ?)+)\]\.map\(k => `https://\$\{k\}\.([a-z.\-]+)/', bases)
              for k in re.findall(r'"([a-z])"', letters)}
    assert {h.removeprefix("https://") for h in security.TILES} == hosts
    dem = re.search(r'const DEM_TILES = "https://([a-z0-9.\-]+)/', js).group(1)
    assert {h.removeprefix("https://") for h in security.DEM} == {dem}


def test_no_inline_scripts():
    html = (SITE / "index.html").read_text()
    assert not re.search(r"<script(?![^>]*\bsrc=)[^>]*>", html)
    assert not re.search(r"\son[a-z]+=", html)


def test_headers_on_every_answer(server):  # noqa: F811
    for path in ("/", "/app.js", "/theme.js", "/api/me", "/nothing-here"):
        status, _, headers = get(server, path)
        assert headers["Content-Security-Policy"] == security.policy(), path
        assert headers["X-Frame-Options"] == "DENY" and headers["X-Content-Type-Options"] == "nosniff", path
    assert "frame-ancestors" not in security.policy(meta=True) and "script-src 'self';" in security.policy()


def test_health(server):  # noqa: F811
    status, body, _ = get(server, "/api/health")
    assert status == 200 and b'"ok": true' in body


class _Fake:
    address = Handler.address
    proxy_files = False

    def __init__(self, secure, forwarded=None):
        self.secure, self.client_address = secure, ("10.0.0.1", 1)
        self.headers = {"X-Forwarded-For": forwarded} if forwarded is not None else {}


def test_address_behind_the_proxy():
    assert _Fake(False, "6.6.6.6").address() == "10.0.0.1"                 # no proxy: the header is the visitor's own
    assert _Fake(True, "6.6.6.6, 1.2.3.4").address() == "1.2.3.4"           # the proxy's entry, not the visitor's claim
    assert _Fake(True).address() == ""


def test_paths_from_the_environment(monkeypatch, tmp_path):
    monkeypatch.setenv("HYPSO_ROOT", str(tmp_path))
    monkeypatch.setenv("HYPSO_PROD", str(tmp_path / "prod"))
    assert config.catalog() == tmp_path / "catalog" and config.accounts() == tmp_path / "portal/accounts.sqlite"
    assert config.tree() == tmp_path / "prod"
    monkeypatch.delenv("HYPSO_ROOT")
    assert config.root() == Path("~/HYPSO").expanduser()
