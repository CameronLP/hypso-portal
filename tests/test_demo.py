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
    assert "files/undated/venice_1/images/map.webp" in files and "index.html" in files and "demo.js" in files and "demo.js" in (out / "index.html").read_text()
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


def test_only_the_captures_of_the_datasets_chosen(tmp_path):
    """--datasets: the captures of these datasets only, each listed in these only (the others are not named in the copy)."""
    folder = tmp_path / "library/captures/2026/2026_01/venice_1"
    (folder / "images").mkdir(parents=True)
    (folder / "images/map.webp").write_bytes(b"x")
    member = lambda *names: [{"dataset": d, "folder": str(folder)} for d in names]
    captures = [{"name": n, "time": "2026-01-01T00:00:00Z", "processed": True, "datasets": member(*sets), "products": []}
                for n, sets in (("venice_1", ("aoc", "requested")), ("gloria_2", ("hyper",)), ("trondheim_3", ("requested",)))]
    catalog, reports = tmp_path / "catalog", tmp_path / "reports"
    catalog.mkdir()
    reports.mkdir()
    for name, value in (("captures", {"built": "now", "captures": captures}), ("datasets", {"built": "now", "datasets": [{"name": d, "captures": 1} for d in ("aoc", "hyper", "requested")]}),
                        ("footprints", {"type": "FeatureCollection", "features": [{"type": "Feature", "id": c["name"], "geometry": None} for c in captures]})):
        (catalog / f"{name}.json").write_text(json.dumps(value))
    (reports / "validation/report/aeronet_oc").mkdir(parents=True)        # the Validation page: its analysis, and the points of the captures here
    (reports / "validation/report/aeronet_oc/index.json").write_text('{"methods": ["ocsmart"]}')
    (reports / "validation/report/aeronet_oc/report.json").write_text('{"tables": "/home/someone/tables"}')   # the run's record: not copied
    (reports / "validation.json").write_text(json.dumps({"captures": ["venice_1", "trondheim_3"], "references": {"aeronet_oc": {"pairs": [[0, "venice_1"], [1, "trondheim_3"]]}}}))
    (reports / "validation/satellites.json").write_text(json.dumps({"sensors": [{"sensor": "s3a_olci", "ratios": [{"n": 2}], "matchups": [["a", "venice_1"], ["b", "trondheim_3"]],
                                                                               "satellite": [[0.004], [0.003]], "hypso": {"ocsmart": [[0.005], None]}}]}))
    out = tmp_path / "view"
    (out / "validation/report").mkdir(parents=True)                         # where older copies put the analysis by mistake
    (out / "reports/validation/report/aeronet_oc").mkdir(parents=True)
    (out / "reports/validation/report/aeronet_oc/gone.png").write_bytes(b"x")   # no longer in the portal's
    (out / "catalog").mkdir()
    (out / "catalog/captures.json").write_text("{}")
    assert build(out, catalog, reports, 5, view_only=True, datasets=["aoc", "hyper"], update=True)["captures"] == 2
    assert json.loads((out / "reports/validation/report/aeronet_oc/index.json").read_text()) == {"methods": ["ocsmart"]} and not (out / "validation").exists()
    assert not (out / "reports/validation/report/aeronet_oc/report.json").exists() and leaks(out) == []
    assert not (out / "reports/validation/report/aeronet_oc/gone.png").exists()
    assert json.loads((out / "reports/validation.json").read_text()) == {"captures": ["venice_1"], "unmatched": {}, "references": {"aeronet_oc": {"pairs": [[0, "venice_1"]]}}}
    assert json.loads((out / "reports/validation/satellites.json").read_text()) == {"sensors": [{"sensor": "s3a_olci", "ratios": [{"n": 2}], "matchups": [["a", "venice_1"]],
                                                                                              "satellite": [[0.004]], "hypso": {"ocsmart": [[0.005]]}}]}   # statistics of all, points of these
    got = json.loads((out / "catalog/captures.json").read_text())["captures"]
    assert {c["name"]: [m["dataset"] for m in c["datasets"]] for c in got} == {"venice_1": ["aoc"], "gloria_2": ["hyper"]}
    assert [(d["name"], d["captures"]) for d in json.loads((out / "catalog/datasets.json").read_text())["datasets"]] == [("aoc", 1), ("hyper", 1)]
    assert "trondheim_3" not in (out / "catalog/footprints.json").read_text() and "requested" not in (out / "catalog/captures.json").read_text()
    both = tmp_path / "both"                                                # --validation-captures: also those the Validation pages count, library only
    assert build(both, catalog, reports, 5, view_only=True, datasets=["aoc", "hyper"], validation_captures=True)["captures"] == 3
    got = json.loads((both / "catalog/captures.json").read_text())["captures"]
    assert {c["name"]: [(m["dataset"], m.get("matchups")) for m in c["datasets"]] for c in got} == {"venice_1": [("aoc", None)], "gloria_2": [("hyper", None)], "trondheim_3": [("_library", 0)]}
    assert "files/undated/trondheim_3/images/map.webp" in {str(p.relative_to(both)) for p in both.rglob("*.webp")}   # its pictures, from its folder
    assert json.loads((both / "reports/validation.json").read_text())["references"]["aeronet_oc"]["pairs"] == [[0, "venice_1"], [1, "trondheim_3"]]
    assert len(json.loads((both / "reports/validation/satellites.json").read_text())["sensors"][0]["matchups"]) == 2
    assert [(d["name"], d["captures"]) for d in json.loads((both / "catalog/datasets.json").read_text())["datasets"]] == [("aoc", 1), ("hyper", 1)]
    assert "trondheim_3" in (both / "catalog/footprints.json").read_text() and "requested" not in (both / "catalog/captures.json").read_text() and leaks(both) == []



def test_hypso1_validation_in_the_copy(tmp_path):
    """HYPSO-1's validation (reports/validation/hypso1/) is copied like HYPSO-2's: its statistics of all its matchups, the
    points and captures of the copy only; with --validation-captures its counted captures come too; gone when the portal
    has none."""
    import shutil
    folder = tmp_path / "library/captures/2026/2026_01/venice_1"
    folder.mkdir(parents=True)
    captures = [{"name": n, "time": "2026-01-01T00:00:00Z", "processed": True, "datasets": [{"dataset": d, "folder": str(folder)}], "products": []}
                for n, d in (("venice_1", "aoc"), ("ariake_4", "other"), ("trondheim_3", "other"))]
    catalog, reports = tmp_path / "catalog", tmp_path / "reports"
    catalog.mkdir()
    for name, value in (("captures", {"built": "now", "captures": captures}), ("datasets", {"built": "now", "datasets": [{"name": d, "captures": 1} for d in ("aoc", "other")]}),
                        ("footprints", {"type": "FeatureCollection", "features": [{"type": "Feature", "id": c["name"], "geometry": None} for c in captures]})):
        (catalog / f"{name}.json").write_text(json.dumps(value))
    one = reports / "validation/hypso1"
    (one / "report/aeronet_oc").mkdir(parents=True)
    (reports / "validation.json").write_text(json.dumps({"captures": ["venice_1"], "references": {"aeronet_oc": {"pairs": [[0, "venice_1"]]}}}))
    (one / "validation.json").write_text(json.dumps({"hypso": "HYPSO-1", "captures": ["ariake_4", "trondheim_3"],
                                                     "references": {"aeronet_oc": {"pairs": [[0, "ariake_4"], [1, "trondheim_3"]]}}}))
    (one / "report/aeronet_oc/index.json").write_text('{"hypso": "HYPSO-1"}')
    (one / "satellites.json").write_text(json.dumps({"sensors": [{"sensor": "pace_oci", "matchups": [["a", "ariake_4"], ["b", "trondheim_3"]],
                                                                  "satellite": [[0.004], [0.003]], "hypso": {"toybox": [[0.005], None]}}]}))
    (reports / "validation/ariake_4.json").write_text('{"capture": "ariake_4"}')
    out = tmp_path / "view"
    assert build(out, catalog, reports, 5, view_only=True, datasets=["aoc"], validation_captures=True)["captures"] == 3
    got = json.loads((out / "reports/validation/hypso1/validation.json").read_text())
    assert got["captures"] == ["ariake_4", "trondheim_3"] and got["hypso"] == "HYPSO-1"
    assert json.loads((out / "reports/validation/hypso1/report/aeronet_oc/index.json").read_text()) == {"hypso": "HYPSO-1"}
    assert (out / "reports/validation/ariake_4.json").is_file()                     # a capture's own file: in validation/
    assert json.loads((out / "reports/validation.json").read_text())["captures"] == ["venice_1"]
    small = tmp_path / "small"                                                  # without --validation-captures: only venice_1
    build(small, catalog, reports, 5, view_only=True, datasets=["aoc"])
    sats = json.loads((small / "reports/validation/hypso1/satellites.json").read_text())["sensors"][0]
    assert sats["matchups"] == [] and json.loads((small / "reports/validation/hypso1/validation.json").read_text())["references"]["aeronet_oc"]["pairs"] == []
    shutil.rmtree(one)                                                          # the portal has no HYPSO-1 matchup any more
    build(out, catalog, reports, 5, view_only=True, datasets=["aoc"], validation_captures=True, update=True)
    assert not (out / "reports/validation/hypso1").exists() and (out / "reports/validation.json").is_file()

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
    past = (out / "files/undated/a_1/images/map.webp").stat().st_mtime + 10
    for p in out.rglob("*"):                                                   # the copy made a while after its sources
        os.utime(p, (past, past))
    (folders["a_1"] / "images/map.webp").write_bytes(b"new")
    os.utime(folders["a_1"] / "images/map.webp", (past + 10, past + 10))
    (out / "files/d/old_3/images").mkdir(parents=True)                         # the older layout, with the dataset
    catalog_of(["a_1"])                                                        # b_2 is no longer in it
    told = build(out, catalog, reports, 5, view_only=True, update=True, map_only=True)
    assert told["pictures"] == 1 and told["swaths"] == 0 and told["removed"] == 3
    assert (out / "files/undated/a_1/images/map.webp").read_bytes() == b"new"
    assert not (out / "files/undated/b_2").exists() and not (out / "swaths/undated/b_2").exists() and not (out / "files/d").exists()
    assert sorted(p.name for p in (out / "swaths/undated/a_1").iterdir()) == ["rgb_map.webp"]


def test_values_under_the_mouse_come_with_the_chosen_products(tmp_path, monkeypatch):
    """--values: the value files (f_<field>_map.v.png) of the products chosen, with the masks and quality flags, and
    renders.json saying which fields each capture has, so the site reads only those."""
    import portal.build.demo as demo
    folder = tmp_path / "library/a_1"
    (folder / "images").mkdir(parents=True)
    swaths = tmp_path / "reports/swaths/standard/a_1"
    swaths.mkdir(parents=True)
    for f in ("chl_oci", "rrs_443", "flags", "q_ocsmart"):
        (swaths / f"f_{f}_map.webp").write_bytes(b"w")
        (swaths / f"f_{f}_map.v.png").write_bytes(b"v")
    catalog, reports = tmp_path / "catalog", tmp_path / "reports"
    catalog.mkdir()
    (catalog / "captures.json").write_text(json.dumps({"captures": [{"name": "a_1", "time": "2026-01-01T00:00:00Z", "processed": True, "datasets": [{"dataset": "d", "folder": str(folder)}], "products": []}]}))
    (catalog / "datasets.json").write_text(json.dumps({"datasets": [{"name": "d"}]}))
    (catalog / "footprints.json").write_text(json.dumps({"type": "FeatureCollection", "features": []}))
    (reports / "renders.json").write_text(json.dumps({"fields": {}, "captures": {"a_1": {"fields": ["chl_oci", "rrs_443", "flags", "q_ocsmart"], "values": True}}}))
    monkeypatch.setattr(demo, "report_dir", lambda root, folder, name: root / "standard" / name)
    out = tmp_path / "view"
    assert build(out, catalog, reports, 0, view_only=True, values="chl_*")["values"] == 3
    assert sorted(p.name for p in (out / "swaths/undated/a_1").glob("*.v.png")) == ["f_chl_oci_map.v.png", "f_flags_map.v.png", "f_q_ocsmart_map.v.png"]
    assert json.loads((out / "reports/renders.json").read_text())["captures"]["a_1"]["values"] == ["chl_oci", "flags", "q_ocsmart"]
    build(out, catalog, reports, 0, view_only=True, update=True)                 # without --values: none, and none said
    assert not list((out / "swaths/a_1").glob("*.v.png")) and json.loads((out / "reports/renders.json").read_text())["captures"]["a_1"]["values"] == []
    build(out, catalog, reports, 0, view_only=True, update=True, values="all")
    assert len(list((out / "swaths/undated/a_1").glob("*.v.png"))) == 4


def test_captures_in_year_and_month_folders_as_the_library(tmp_path):
    """files|swaths|reports/YYYY/YYYY_MM/<capture>: an older copy's flat capture folders are moved there, not copied again;
    what is not a capture of the copy is removed, the year and month folders of those that are kept."""
    from portal.build.demo import prune, relayout
    out, name = tmp_path / "view", "venice_2025-03-04T10-38-05Z"
    (out / "files" / name / "images").mkdir(parents=True)
    (out / "files" / name / "images/map.webp").write_bytes(b"m")
    (out / "swaths" / "gone_2024-01-01T00-00-00Z").mkdir(parents=True)
    assert relayout(out) == 2
    assert (out / "files/2025/2025_03" / name / "images/map.webp").read_bytes() == b"m" and not (out / "files" / name).exists()
    keep = {"files": {f"2025/2025_03/{name}"}, "swaths": set(), "reports": set()}
    assert prune(out, keep) == 1 and (out / "files/2025/2025_03" / name).is_dir() and not any((out / "swaths").iterdir())


def test_georeferencing_versions_of_the_swaths_come_too(tmp_path, monkeypatch):
    """swaths/<capture>/direct/...: a georeferencing version's pictures, in its folder, copied and cleaned as the others."""
    import portal.build.demo as demo
    folder = tmp_path / "library/a_1"
    (folder / "images").mkdir(parents=True)
    swaths = tmp_path / "reports/swaths/standard/a_1"
    (swaths / "direct").mkdir(parents=True)
    for f in ("l1a_map.webp", "direct/l1a_map.webp", "direct/l1a.webp"):
        (swaths / f).write_bytes(b"s")
    catalog, reports = tmp_path / "catalog", tmp_path / "reports"
    catalog.mkdir()
    (catalog / "captures.json").write_text(json.dumps({"captures": [{"name": "a_1", "time": "2026-01-01T00:00:00Z", "processed": True, "datasets": [{"dataset": "d", "folder": str(folder)}], "products": []}]}))
    (catalog / "datasets.json").write_text(json.dumps({"datasets": [{"name": "d"}]}))
    (catalog / "footprints.json").write_text(json.dumps({"type": "FeatureCollection", "features": []}))
    monkeypatch.setattr(demo, "report_dir", lambda root, folder, name: root / "standard" / name)
    out = tmp_path / "view"
    build(out, catalog, reports, 0, view_only=True)
    build(out, catalog, reports, 0, view_only=True, update=True, map_only=True)
    assert sorted(str(p.relative_to(out / "swaths/undated/a_1")) for p in (out / "swaths/undated/a_1").rglob("*.webp")) == ["direct/l1a_map.webp", "l1a_map.webp"]
    (swaths / "direct/l1a_map.webp").unlink()
    (swaths / "direct/l1a.webp").unlink()
    (swaths / "direct").rmdir()
    build(out, catalog, reports, 0, view_only=True, update=True, map_only=True)
    assert not (out / "swaths/undated/a_1/direct").exists()
