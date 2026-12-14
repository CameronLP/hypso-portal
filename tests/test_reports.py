import sys

from portal.build import reports


def command(code):
    return [sys.executable, "-c", code]


def test_report_replaces_only_when_it_worked(tmp_path):
    target = tmp_path / "standard" / "venice_1"
    page = f"open({str(target.with_name('.venice_1.new') / 'page.json')!r}, 'w').write('one')"
    assert reports.make_report(tmp_path, target, "f1", command(page))
    assert (target / "page.json").read_text() == "one" and reports.up_to_date(target, "f1")
    assert not reports.up_to_date(target, "f2")
    assert not reports.make_report(tmp_path, target, "f2", command("raise SystemExit(1)"))
    assert not reports.make_report(tmp_path, target, "f2", command("pass"))
    assert (target / "page.json").read_text() == "one" and reports.up_to_date(target, "f1")
    assert sorted(p.name for p in target.parent.iterdir()) == ["venice_1", "venice_1.log"]


def test_only_library_folders_have_reports(tmp_path):
    assert reports.report_dir(tmp_path, "/d/library/standard/captures/venice_1", "venice_1") == tmp_path / "standard" / "undated" / "venice_1"
    assert reports.report_dir(tmp_path, "/d/library/standard/captures/2025/2025_03/v_2025-03-04T10-38-05Z", "v_2025-03-04T10-38-05Z") == tmp_path / "standard" / "2025" / "2025_03" / "v_2025-03-04T10-38-05Z"
    assert reports.report_dir(tmp_path, "/d/other/venice_1", "venice_1") is None


def test_web_figures(tmp_path):
    import json
    import numpy as np
    from PIL import Image
    from portal.build.webp import web_figures
    (tmp_path / "toa").mkdir()
    pixels = (np.random.default_rng(1).random((40, 60, 3)) * 255).astype("uint8")
    Image.fromarray(pixels).save(tmp_path / "toa/rgb.png")
    page = {"sections": [{"figures": [{"src": "toa/rgb.png", "title": "t"}, {"chart": {"src": "not a figure"}}, {"src": "../outside.png"}]}]}
    (tmp_path / "page.json").write_text(json.dumps(page))
    assert web_figures(tmp_path) == 1
    new = json.loads((tmp_path / "page.json").read_text())
    assert new["sections"][0]["figures"][0]["src"] == "toa/rgb.webp" and (tmp_path / "toa/rgb.png").is_file()
    assert (np.asarray(Image.open(tmp_path / "toa/rgb.webp").convert("RGB")) == pixels).all()      # lossless
    assert web_figures(tmp_path) == 0                                                                # nothing left to do
