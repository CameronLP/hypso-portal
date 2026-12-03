import netCDF4
import numpy as np

from portal.build.facts import composition, facts_of


def test_every_pixel_is_counted_once():
    flags = np.array([[0, 1, 2, 4], [8, 12, 5, 15]])
    c = composition(flags, [1, 2, 4, 8], "saturated corrupted land cloud")
    assert abs(sum(c.values()) - 1) < 1e-12
    assert {k: round(v * 8) for k, v in c.items()} == {"corrupted": 2, "cloud": 2, "land": 2, "saturated": 1, "clear_water": 1}


def test_facts(tmp_path):
    flags = np.zeros((10, 10), np.uint8)
    flags[:5] = 4
    flags[5, :5] = 8
    with netCDF4.Dataset(tmp_path / "a.L1C.nc", "w") as ds:
        ds.createDimension("y", 10), ds.createDimension("x", 10)
        v = ds.createVariable("pixel_flags", "u1", ("y", "x"))
        v[:] = flags
        v.flag_masks, v.flag_meanings = np.array([1, 2, 4, 8], "u1"), "saturated corrupted land cloud"
        ds.createVariable("rhot_560", "f4", ("y", "x"))[:] = 1
    with netCDF4.Dataset(tmp_path / "a.L2A.RRS.m.nc", "w") as ds:
        ds.createDimension("y", 10), ds.createDimension("x", 10)
        r = ds.createVariable("Rrs_560", "f4", ("y", "x"), fill_value=np.nan)
        r[:] = np.where(np.arange(100).reshape(10, 10) >= 90, np.nan, 0.01)
        r.wavelength = 560.0
        ds.createVariable("pixel_flags", "u1", ("y", "x"))[:] = flags
    f = facts_of(tmp_path, [("a.L1C.nc", "L1C", None, None, None), ("a.L2A.RRS.m.nc", "L2A", "RRS", "m", None)])
    assert f["bands"] == 1 and f["clear_pixels"] == 45 and abs(f["usable"] - 0.9) < 1e-9
    assert abs(f["coverage"]["m"] - 35 / 45) < 1e-9
