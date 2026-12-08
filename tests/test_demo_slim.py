"""portal.demo --lossy / --map-only / --slim: a copy made smaller for a web space with a quota."""
import json

from PIL import Image

import sys

from portal.build.demo import MAP_ONLY, SITE, main, slim


def test_slim_makes_figures_lossy_and_keeps_only_north_up(tmp_path):
    out = tmp_path / "viewer"
    (out / "catalog").mkdir(parents=True)
    (out / "catalog/captures.json").write_text("{}")
    (out / "index.html").write_text("<head><title>HYPSO Viewer</title></head>")
    fig = out / "reports/korea/c1/spectral/rgb.webp"
    fig.parent.mkdir(parents=True)
    noise = Image.effect_noise((400, 300), 60).convert("RGB")
    noise.save(fig, "WEBP", lossless=True)
    swath = out / "swaths/korea/c1"
    swath.mkdir(parents=True)
    for name in ("l2a_rrs_ocsmart.webp", "l2a_rrs_ocsmart_map.webp"):
        noise.save(swath / name, "WEBP", lossless=True)
    before = fig.stat().st_size
    told = slim(out, lossy=80, map_only=True)
    assert told["figures"] == 1 and told["swaths"] == 1 and told["saved_mb"] >= 0
    assert fig.stat().st_size < before and Image.open(fig).size == (400, 300)
    assert sorted(p.name for p in swath.iterdir()) == ["l2a_rrs_ocsmart_map.webp"]
    assert (out / "index.html").read_text().count(MAP_ONLY) == 1
    assert json.loads((out / "reports/lossy.json").read_text()) == ["reports/korea/c1/spectral/rgb.webp"]
    again = fig.stat().st_size
    assert slim(out, lossy=80, map_only=True) == {"figures": 0, "swaths": 0, "saved_mb": 0}      # run again: nothing more
    assert fig.stat().st_size == again and (out / "index.html").read_text().count(MAP_ONLY) == 1


def test_site_renews_only_the_website(tmp_path, monkeypatch):
    """--site: the current site into a copy made before, view-only and map-only as it was; the data untouched."""
    out = tmp_path / "viewer"
    (out / "catalog").mkdir(parents=True)
    (out / "catalog/captures.json").write_text('{"captures": []}')
    (out / "app.js").write_text("old")
    (out / "index.html").write_text('<head><meta name="hypso-view" content="1">\n' + MAP_ONLY + "<title>HYPSO Viewer</title></head>")
    monkeypatch.setattr(sys, "argv", ["demo", str(out), "--site"])
    main()
    index = (out / "index.html").read_text()
    assert (out / "app.js").read_text() == (SITE / "app.js").read_text() and (out / "js/core.js").is_file()
    assert index.count(MAP_ONLY) == 1 and index.count('name="hypso-view"') == 1 and "<title>HYPSO Viewer</title>" in index
    assert not (out / "demo.js").exists() and (out / "catalog/captures.json").read_text() == '{"captures": []}'
