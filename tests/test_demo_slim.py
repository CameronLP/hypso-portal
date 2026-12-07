"""portal.demo --lossy / --map-only / --slim: a copy made smaller for a web space with a quota."""
import json

from PIL import Image

from portal.build.demo import MAP_ONLY, slim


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
