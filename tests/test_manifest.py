import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from reports import manifest  # noqa: E402


def test_blocks_keep_headings_tables_and_texts():
    html = "<h2>📐 Calibration</h2><p>A <b>bold</b> word</p><table><tr><th>Name</th><td>V3 — x</td></tr><tr><td>b</td><td>—</td></tr></table><pre>a\n  b</pre><script>no</script>"
    assert manifest.blocks(html) == [
        {"type": "heading", "text": "Calibration"}, {"type": "text", "text": "A bold word"},
        {"type": "table", "rows": [["Name", "V3: x"], ["b", ""]]}, {"type": "pre", "text": "a\n  b"}]


def test_figures_go_to_their_section(tmp_path):
    names = ["spectral_analysis/rhot_rgb_natural.png", "spectral_analysis/dps/rhos_sample.png", "spectral_analysis/machi/rhos_sample.png",
             "comparison/comparison_spectra_dps.png", "comparison/L2A_rhos/ac_difference.png", "masks/land_mask.png",
             "aux_products/ocsmart/solar_zenith_map.png", "aux_products/ocsmart/pixel_flags_map.png", "bgc_products/chlor_a_yoc_map.png", "static_map.png"]
    for n in names:
        (tmp_path / n).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / n).write_bytes(b"")
    chart = 'var data = [{"x": [1], "y": [null], "mode": "lines", "name": "a"}];\nvar layout = {"xaxis": {"title": "nm"}, "yaxis": {"title": "r"}};\nvar config = {};'
    (tmp_path / "comparison/comparison_spectra_chart_dps.html").write_text(chart)
    (tmp_path / "spectral_analysis/dps/rhos_sample_chart.html").write_text(chart)
    found = manifest.figures(tmp_path, ["ocsmart", "dps", "machi"])
    where = {k: [i.get("src") for i in v] for k, v in found.items()}
    assert where["toa"] == [names[0]] and where["machi"] == [names[2]] and where["compare"] == [names[4]]
    assert where["quality"] == [names[7], names[5]] and where["geometry"] == [names[6]] and where["ocsmart"] == [names[8]]
    assert len(found["dps"]) == 2 and all(i["chart"]["lines"][0] == {"name": "a", "x": [1], "y": [None]} for i in found["dps"])
    assert manifest.place("landvi_products/srem/ndvi_map.png", ["dps", "srem"]) == "srem"      # SREM's vegetation indices
    assert manifest.METHODS["srem"] == "SREM"


def test_values_are_json():
    import numpy as np
    json.dumps(manifest.plain({"a": np.float32("nan"), "b": np.arange(2), "c": np.int64(3), "d": Path("x")}), allow_nan=False)


def test_masks_follow_the_files_own_bits():
    import numpy as np
    from analysis.masks import get_masks
    flags = np.array([0, 1, 2, 4, 8], dtype=np.uint8)
    masks = get_masks(flags, [1, 2, 4, 8], "saturated land cloud corrupted")
    assert [list(masks[n]).index(True) for n in ("clear_water", "saturated", "land", "cloud", "corrupted")] == [0, 1, 2, 3, 4]
    old = get_masks(flags, [1, 2], "land cloud")
    assert list(old["land"]).index(True) == 1 and not old["corrupted"].any()
