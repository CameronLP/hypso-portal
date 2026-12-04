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
    assert renders.update(tmp_path / "catalog", reports) == (0, 1, 0)
    (folder / ".lock").touch()
    (reports / "renders.json").unlink()
    assert renders.update(tmp_path / "catalog", reports) == (0, 0, 1)
