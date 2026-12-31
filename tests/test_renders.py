import pytest
import json
import sqlite3

import netCDF4
import numpy as np

from portal.build import renders


def test_scales():
    table = renders.colours("viridis")
    values = np.array([[0.1, 30, 1e9, 0, -1, np.nan]])
    out = renders.shade(values, True, 0.1, 30, table)
    assert (out[0, 0, :3] == table[0]).all() and (out[0, 1, :3] == table[255]).all() and (out[0, 2, :3] == table[255]).all()
    assert list(out[0, :, 3]) == [255, 255, 255, 0, 0, 0]
    out = renders.shade(np.array([[-1, 0, 0.01, np.nan]]), False, 0, 0.02, table)
    assert list(out[0, :, 3]) == [255, 255, 255, 0] and (out[0, 2, :3] == table[128]).all()
    assert set(renders.legend()) == set(renders.FIELDS) and len(renders.legend()["chl_yoc"]["stops"]) == 17
    assert {f"rrs_{nm}_{m}" for nm in (443, 490, 560, 665) for m in ("polymer", "acolite")} <= set(renders.FIELDS)
    assert renders.legend()["rrs_443_polymer"]["group"] == "RRS" and renders.legend()["chl_polymer"]["group"] == "BGC" and renders.legend()["flags"]["group"] is None


def test_pictures_are_made_once(tmp_path):
    folder = tmp_path / "library/standard/captures/venice_2026-01-01T00-00-00Z"
    folder.mkdir(parents=True)
    with netCDF4.Dataset(folder / "a.L2B.BGC.ocsmart.nc", "w") as ds:
        ds.createDimension("y", 4)
        ds.createDimension("x", 5)
        ds.createVariable("chlor_a_yoc", "f4", ("y", "x"), fill_value=np.nan)[:] = np.where(np.arange(20).reshape(4, 5) > 3, 1.0, np.nan)
    with netCDF4.Dataset(folder / "a.L1C.nc", "w") as ds:
        ds.createDimension("y", 4)
        ds.createDimension("x", 5)
        v = ds.createVariable("pixel_flags", "u1", ("y", "x"))
        v.flag_masks, v.flag_meanings = np.array([1, 2, 4, 8], "u1"), "saturated corrupted land cloud"
        v[:] = 4
    with netCDF4.Dataset(folder / "a.L2A.RRS.ocsmart.nc", "w") as ds:
        ds.createDimension("y", 4)
        ds.createDimension("x", 5)
        for nm in (441, 700):
            r = ds.createVariable(f"Rrs_{nm}", "f4", ("y", "x"))
            r.wavelength = float(nm)
            r[:] = 0.005
    (tmp_path / "catalog").mkdir()
    with sqlite3.connect(tmp_path / "catalog/catalog.sqlite") as db:
        db.execute("CREATE TABLE dataset_captures (dataset, capture, folder)")
        db.execute("CREATE TABLE products (folder, file, level, grp, method, label, size, sha256)")
        db.execute("INSERT INTO dataset_captures VALUES ('d', ?, ?)", (folder.name, str(folder)))
        db.executemany("INSERT INTO products VALUES (?, ?, ?, ?, ?, NULL, 1, ?)", [(str(folder), "a.L1C.nc", "L1C", None, None, "x"), (str(folder), "a.L2B.BGC.ocsmart.nc", "L2B", "BGC", "ocsmart", "x"), (str(folder), "a.L2A.RRS.ocsmart.nc", "L2A", "RRS", "ocsmart", "x")])
    reports = tmp_path / "reports"
    assert renders.update(tmp_path / "catalog", reports) == (1, 0, 0)
    data = json.loads((reports / "renders.json").read_text())
    assert data["captures"][folder.name]["fields"] == ["chl_yoc", "rrs_443", "flags"]          # no band near 490, 560 or 665
    assert (reports / "swaths/standard" / "2026" / "2026_01" / folder.name / "f_chl_yoc.webp").is_file()
    stats = json.loads((reports / "stats.json").read_text())
    assert stats["captures"][folder.name]["chl_yoc"]["n"] == 16 and stats["captures"][folder.name]["flags"]["f"]["land"] == 20
    assert "stats" not in data["captures"][folder.name] and len(stats["edges"]["chl_yoc"]) == renders.BINS + 1
    assert renders.update(tmp_path / "catalog", reports) == (0, 1, 0)
    assert renders.update(tmp_path / "catalog", reports, names={"other_2026-01-01T00-00-00Z"}) == (0, 0, 0)   # only those
    assert folder.name in json.loads((reports / "renders.json").read_text())["captures"]                       # the others kept
    assert renders.update(tmp_path / "catalog", reports, names={folder.name}, force=True) == (1, 0, 0)          # made again
    (folder / ".lock").touch()
    (reports / "renders.json").unlink()
    assert renders.update(tmp_path / "catalog", reports) == (0, 0, 1)


def _decode(raw, integer=False):
    h = (raw[..., 0].astype(np.uint16) << 8) | raw[..., 1]
    return h if integer else h.view(np.float16).astype(float)


def test_values_beside_the_map_pictures(tmp_path, monkeypatch):
    from PIL import Image
    folder, target = tmp_path / "cap", tmp_path / "out"
    folder.mkdir()
    chl = np.array([[0.05, 1.234, 29.0], [np.nan, 300.0, 2e6]])
    with netCDF4.Dataset(folder / "a.L1C.nc", "w") as ds:
        ds.createDimension("y", 2)
        ds.createDimension("x", 3)
        v = ds.createVariable("pixel_flags", "u1", ("y", "x"))
        v.flag_masks, v.flag_meanings = np.array([1, 2, 4, 8], "u1"), "saturated corrupted land cloud"
        v[:] = [[0, 4, 8], [12, 1, 0]]
    with netCDF4.Dataset(folder / "a.L2B.BGC.polymer.nc", "w") as ds:
        ds.createDimension("y", 2)
        ds.createDimension("x", 3)
        ds.createVariable("chla", "f4", ("y", "x"), fill_value=np.nan)[:] = chl
    with netCDF4.Dataset(folder / "a.L2A.RRS.polymer.nc", "w") as ds:
        ds.createDimension("y", 2)
        ds.createDimension("x", 3)
        v = ds.createVariable("polymer_flags", "u2", ("y", "x"))
        v.flag_meanings = "LAND CLOUD_BASE L1_INVALID OUT_OF_BOUNDS EXCEPTION THICK_AEROSOL HIGH_AIR_MASS EXTERNAL_MASK CASE2 INCONSISTENCY ANOMALY_RWMOD_BLUE"
        v.flag_masks = np.array([1, 2, 4, 16, 32, 64, 128, 512, 1024, 2048, 4096], "u2")
        v[:] = [[0, 2, 1024], [3072, 1, 0]]
    with netCDF4.Dataset(folder / "a.L2A.RRS.ocsmart.nc", "w") as ds:
        ds.createDimension("y", 2)
        ds.createDimension("x", 3)
        ds.createVariable("ocsmart_l2_flags", "i2", ("y", "x"))[:] = [[0, 16, 64], [256, 1024, 1]]
    index = np.array([[0, 1, 2, 3], [4, 5, -1, -1]])                    # the map: 2 x 4 cells, two outside the swath
    monkeypatch.setattr(renders, "map_grid", lambda *a: index)
    made = renders.make(folder, target, [("a.L1C.nc", "L1C", None, None, None), ("a.L2B.BGC.polymer.nc", "L2B", "BGC", "polymer", None),
                                         ("a.L2A.RRS.polymer.nc", "L2A", "RRS", "polymer", None), ("a.L2A.RRS.ocsmart.nc", "L2A", "RRS", "ocsmart", None)])
    assert made == ["chl_polymer", "flags", "q_ocsmart", "q_polymer"]
    raw = np.asarray(Image.open(target / "f_chl_polymer_map.v.png"))
    assert raw.shape == (2, 4, 4) and list(raw[..., 3].ravel()) == [255, 255, 255, 0, 255, 255, 0, 0]
    got = _decode(raw).ravel()
    np.testing.assert_allclose(got[[0, 1, 2, 4]], [0.05, 1.234, 29.0, 300.0], rtol=1e-3)
    assert np.isinf(got[5])                                              # past half precision: infinite, said so in the browser
    assert list(_decode(np.asarray(Image.open(target / "f_flags_map.v.png")), True).ravel()[:6]) == [0, 1, 2, 3, 4, 0]   # land 1, cloud 2, saturated 4
    assert list(_decode(np.asarray(Image.open(target / "f_q_polymer_map.v.png")), True).ravel()[:6]) == [0, 2, 1024, 3072, 1, 0]
    assert list(_decode(np.asarray(Image.open(target / "f_q_ocsmart_map.v.png")), True).ravel()[:6]) == [0, 16, 64, 256, 1024, 1]
    legend = renders.legend()
    assert legend["q_ocsmart"]["bits"][0] == ["invalid radiance", 1] and legend["flags"]["bits"] == [["land", 1], ["cloud", 2], ["saturated", 4], ["corrupted", 8]]
    with netCDF4.Dataset(folder / "a.L2A.RRS.polymer.nc", "a") as ds:  # other bits than we know: no picture rather than a wrong one
        ds["polymer_flags"].flag_meanings = "LAND CLOUD_BASE L1_INVALID OUT_OF_BOUNDS EXCEPTION THICK_AEROSOL HIGH_AIR_MASS EXTERNAL_MASK CASE2 INCONSISTENCY NEW_FLAG"
    assert "q_polymer" not in renders.make(folder, target, [("a.L2A.RRS.polymer.nc", "L2A", "RRS", "polymer", None)])


def test_statistics_for_the_filters():
    values = np.array([[0.05, 0.1, 1.0, 1.0], [5.0, 30.0, 100.0, np.nan], [-1, 0, 2.0, 2.0]])
    s = renders.summary("chl_yoc", values)                                # log scale 0.1..30: -1 and 0 are no value there
    assert s["n"] == 9 and s["p50"] == 2.0 and sum(s["h"]) == 9 and len(s["h"]) == renders.BINS + 2
    assert s["h"][0] == 1 and s["h"][-1] == 1 and s["h"][1] == 1 and s["h"][-2] == 1      # 0.05 below, 100 above, 0.1 and 30 the ends
    e = renders.edges("chl_yoc")
    assert len(e) == renders.BINS + 1 and e[0] == 0.1 and e[-1] == 30
    assert renders.summary("rrs_443", np.full((2, 2), np.nan)) == {"n": 0}
    f = renders.flag_summary("q_ocsmart", np.array([[0, 16, 64], [64, 1, 0]]))
    assert f["n"] == 6 and f["f"]["cloud"] == 2 and f["f"]["land"] == 1 and f["f"]["invalid radiance"] == 1


def test_pictures_from_the_setting(tmp_path):
    """products.yaml: the pictures of before with their keys, a picture per method from methods, and its mistakes told."""
    assert renders.FIELDS["rrs_443"][4] == "ocsmart" and renders.FIELDS["rrs_443_polymer"][0] == "Rrs 443 nm, POLYMER"
    assert renders.FIELDS["rhos_560_machi"][2:5] == ("L2A", "RHOS", "machi")
    assert {"chl_polymer", "chl_mishra_acolite", "spm_polymer", "spm_nechad_acolite"} <= set(renders.FIELDS)
    assert [b for _, b, _ in renders.QUALITY["q_ocsmart"]] == [1, 4, 16, 1024, 64, 256]
    bad = tmp_path / "p.yaml"
    bad.write_text("scales: {}\npictures:\n  - {key: x, title: X, heading: H, level: L2B, group: BGC, method: m, variable: v, scale: none}\n")
    with pytest.raises(ValueError, match="no scale"):
        renders.load_products(bad)


def test_kinds_of_the_pictures(tmp_path):
    """Every picture has a kind (products.yaml kinds), whatever its AC tool calls the variable; renders.json carries the
    kinds and the overview setting for the Capture Overview."""
    import re
    assert all(renders.KIND[k] for k in renders.FIELDS)
    assert {renders.KIND[k] for k in ("chl_yoc", "chl_polymer", "chl_mishra_acolite")} == {"chl"}
    assert {renders.KIND[k] for k in ("tsm_yoc", "spm_polymer", "spm_nechad_acolite")} == {"spm"}
    for k in renders.KINDS.values():
        for pattern in (k.get("variables"), k.get("figures")):
            if pattern:
                re.compile(pattern)
    assert set(renders.OVERVIEW["statistics"]) <= set(renders.KINDS)
    renders._write(tmp_path / "renders.json", {})
    data = json.loads((tmp_path / "renders.json").read_text())
    assert data["fields"]["chl_polymer"]["kind"] == "chl" and data["overview"]["previews"][0] == "toa" and "chl" in data["kinds"]


def test_srem_pictures(tmp_path):
    """SREM (the user 2026-12-31): its surface reflectance at 560 nm and its land vegetation indices (L2B.LANDVI.srem, named
    after the correction) are pictures of their own, under Land, on the scale vi."""
    assert {"rhos_560_srem", "ndvi_srem", "evi_srem", "savi_srem"} <= set(renders.FIELDS)
    assert renders.FIELDS["ndvi_srem"][:5] == ("NDVI, SREM", "Land", "L2B", "LANDVI", "srem") and renders.KIND["ndvi_srem"] == "vi"
    folder = tmp_path / "library/captures/2026/2026_12/wavescis_2026-12-05T16-48-51Z"
    folder.mkdir(parents=True)
    for file, names in (("a.L2B.LANDVI.srem.nc", ("ndvi", "evi", "savi")), ("a.L2A.RHOS.srem.nc", ("rhos_560",))):
        with netCDF4.Dataset(folder / file, "w") as ds:
            ds.createDimension("y", 4)
            ds.createDimension("x", 5)
            for n in names:
                v = ds.createVariable(n, "f4", ("y", "x"), fill_value=np.nan)
                if n.startswith("rhos"):
                    v.wavelength = 560.0
                v[:] = np.linspace(-0.1, 0.7, 20).reshape(4, 5)
    with netCDF4.Dataset(folder / "a.L1C.nc", "w") as ds:
        ds.createDimension("y", 4)
        ds.createDimension("x", 5)
        v = ds.createVariable("pixel_flags", "u1", ("y", "x"))
        v.flag_masks, v.flag_meanings = np.array([1, 2, 4, 8], "u1"), "saturated corrupted land cloud"
        v[:] = 4
    (tmp_path / "catalog").mkdir()
    with sqlite3.connect(tmp_path / "catalog/catalog.sqlite") as db:
        db.execute("CREATE TABLE dataset_captures (dataset, capture, folder)")
        db.execute("CREATE TABLE products (folder, file, level, grp, method, label, size, sha256)")
        db.execute("INSERT INTO dataset_captures VALUES ('d', ?, ?)", (folder.name, str(folder)))
        db.executemany("INSERT INTO products VALUES (?, ?, ?, ?, ?, NULL, 1, ?)", [
            (str(folder), "a.L1C.nc", "L1C", None, None, "x"), (str(folder), "a.L2B.LANDVI.srem.nc", "L2B", "LANDVI", "srem", "x"),
            (str(folder), "a.L2A.RHOS.srem.nc", "L2A", "RHOS", "srem", "x")])
    reports = tmp_path / "reports"
    assert renders.update(tmp_path / "catalog", reports) == (1, 0, 0)
    fields = json.loads((reports / "renders.json").read_text())["captures"][folder.name]["fields"]
    assert {"rhos_560_srem", "ndvi_srem", "evi_srem", "savi_srem", "flags"} == set(fields)
    stats = json.loads((reports / "stats.json").read_text())["captures"][folder.name]
    assert stats["ndvi_srem"]["n"] == 20

