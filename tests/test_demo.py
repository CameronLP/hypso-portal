import json

from portal.build.demo import build, leaks


def test_the_demo_has_no_products_and_no_paths(tmp_path):
    folder = tmp_path / "library/standard/captures/venice_1"
    (folder / "images").mkdir(parents=True)
    for p in ("thumb.webp", "map.webp"):
        (folder / "images" / p).write_bytes(b"x")
    (folder / "a.L1C.nc").write_bytes(b"x")
    product = {"folder": str(folder), "file": "a.L1C.nc", "sha256": "00", "role": "data"}
    captures = [{"name": n, "time": "2026-01-01T00:00:00Z", "processed": n == "venice_1", "datasets": [{"dataset": "d", "folder": str(folder)}], "products": [product]} for n in ("venice_1", "secret_2")]
    catalog, reports = tmp_path / "catalog", tmp_path / "reports"
    catalog.mkdir()
    reports.mkdir()
    for name, value in (("captures", {"built": "now", "captures": captures}), ("datasets", {"built": "now", "datasets": [{"name": "d", "captures": 2}, {"name": "empty", "captures": 0}]}),
                        ("footprints", {"type": "FeatureCollection", "features": [{"type": "Feature", "id": n, "geometry": None} for n in ("venice_1", "secret_2")]})):
        (catalog / f"{name}.json").write_text(json.dumps(value))
    for name in ("places", "sites", "facts", "swaths"):
        (reports / f"{name}.json").write_text(json.dumps({"captures": {"venice_1": 1, "secret_2": 2}}))
    (reports / "server_captures.json").write_text('{"captures": {"HYPSO-2": ["secret_2"]}}')
    out = tmp_path / "demo"
    assert build(out, catalog, reports, 5)["pictures"] == 2
    files = {str(p.relative_to(out)) for p in out.rglob("*") if p.is_file()}
    assert "files/venice_1/images/map.webp" in files and "index.html" in files and "demo.js" in files and "demo.js" in (out / "index.html").read_text()
    assert not any(f.endswith((".nc", ".sqlite")) for f in files)
    data = (out / "catalog/captures.json").read_text()
    assert "secret_2" not in data + (out / "catalog/footprints.json").read_text() + (out / "reports/facts.json").read_text() + (out / "reports/server_captures.json").read_text() and str(tmp_path) not in data and "sha256" not in data
    assert [d["name"] for d in json.loads((out / "catalog/datasets.json").read_text())["datasets"]] == ["d"]
    assert leaks(out) == []
    (out / "reports/facts.json").write_text('{"x": "/home/someone/data"}')
    assert leaks(out)
    view = tmp_path / "view"                                            # only for looking: no simulated accounts, nothing to ask for
    build(view, catalog, reports, 5, view_only=True, hidden={"venice_1": {"reason": "striping", "time": 1}, "secret_2": {"reason": "x", "time": 1}})
    assert json.loads((view / "reports/hidden.json").read_text()) == {"site": {"venice_1": {"reason": "striping", "time": 1}}}   # hidden for everyone, only those copied
    index = (view / "index.html").read_text()
    assert '<meta name="hypso-view"' in index and "Content-Security-Policy" in index and "demo.js" not in index and not (view / "demo.js").exists() and not (view / "reports/server_captures.json").exists()
    assert "view-only" in (view / "README.txt").read_text() and leaks(view) == []
    assert "<title>HYPSO Viewer</title>" in index and ">HYPSO Viewer</a>" in index and "HYPSO Viewer" in (view / "README.txt").read_text()   # its name
    assert "<title>HYPSO Data Portal</title>" in (out / "index.html").read_text()   # the demo keeps the portal's name


def test_the_real_portal_does_not_load_it():
    from portal.build.demo import SITE
    assert "demo.js" not in (SITE / "index.html").read_text() and not (SITE / "demo.js").exists()


def test_update_copies_only_what_changed_and_removes_what_is_gone(tmp_path, monkeypatch):
    """--update: a copy made before brought up to the portal's data, its lossy figures and north-up-only swaths kept so."""
    import os
    from portal.build.demo import slim
    catalog, reports = tmp_path / "catalog", tmp_path / "reports"
    catalog.mkdir()
    folders = {}
    for n in ("a_1", "b_2"):
        folders[n] = tmp_path / "library" / n
        (folders[n] / "images").mkdir(parents=True)
        (folders[n] / "images/map.webp").write_bytes(b"old")
        (reports / "swaths/standard" / n).mkdir(parents=True)
        for s in ("rgb.webp", "rgb_map.webp"):
            (reports / "swaths/standard" / n / s).write_bytes(b"s")

    def catalog_of(names):
        caps = [{"name": n, "time": f"2026-01-0{i + 1}T00:00:00Z", "processed": True, "datasets": [{"dataset": "d", "folder": str(folders[n])}], "products": []} for i, n in enumerate(names)]
        (catalog / "captures.json").write_text(json.dumps({"captures": caps}))
        (catalog / "datasets.json").write_text(json.dumps({"datasets": [{"name": "d"}]}))
        (catalog / "footprints.json").write_text(json.dumps({"type": "FeatureCollection", "features": []}))
    import portal.build.demo as demo
    monkeypatch.setattr(demo, "report_dir", lambda root, folder, name: root / "standard" / name)         # the reports' layout is not what is tested here
    catalog_of(["a_1", "b_2"])
    out = tmp_path / "view"
    build(out, catalog, reports, 5, view_only=True)
    slim(out, 0, map_only=True)
    past = (out / "files/a_1/images/map.webp").stat().st_mtime + 10
    for p in out.rglob("*"):                                                   # the copy made a while after its sources
        os.utime(p, (past, past))
    (folders["a_1"] / "images/map.webp").write_bytes(b"new")
    os.utime(folders["a_1"] / "images/map.webp", (past + 10, past + 10))
    (out / "files/d/old_3/images").mkdir(parents=True)                         # the older layout, with the dataset
    catalog_of(["a_1"])                                                        # b_2 is no longer in it
    told = build(out, catalog, reports, 5, view_only=True, update=True, map_only=True)
    assert told["pictures"] == 1 and told["swaths"] == 0 and told["removed"] == 3
    assert (out / "files/a_1/images/map.webp").read_bytes() == b"new"
    assert not (out / "files/b_2").exists() and not (out / "swaths/b_2").exists() and not (out / "files/d").exists()
    assert sorted(p.name for p in (out / "swaths/a_1").iterdir()) == ["rgb_map.webp"]
