import netCDF4
import numpy as np

from portal.swaths import make, stretch


def test_orientation_and_mask():
    rgb = np.random.default_rng(0).random((4, 6, 3))
    rgb[0, 1] = np.nan
    out = stretch(rgb)
    assert out.shape == (6, 4, 4)
    assert out[6 - 1 - 1, 0, 3] == 0 and (out[..., 3] == 0).sum() == 1      # line 0, sample 1


def test_products(tmp_path):
    def product(name, prefix):
        with netCDF4.Dataset(tmp_path / name, "w") as ds:
            ds.createDimension("y", 5), ds.createDimension("x", 5)
            for nm in (480, 560, 640, 700):
                v = ds.createVariable(f"{prefix}_{nm}", "f4", ("y", "x"), fill_value=np.nan)
                v[:] = np.random.default_rng(nm).random((5, 5))
                v.wavelength = float(nm)
    product("a.L1C.nc", "rhot")
    product("a.L2A.RRS.m.nc", "Rrs")
    with netCDF4.Dataset(tmp_path / "a-l1a.nc", "w") as ds:
        g = ds.createGroup("products")
        g.createDimension("y", 5), g.createDimension("x", 5), g.createDimension("b", 4)
        g.createVariable("dn", "u2", ("y", "x", "b"))[:] = 3
    found = make(tmp_path, tmp_path / "out", [("a.L1C.nc", "L1C", None, None, None), ("a.L2A.RRS.m.nc", "L2A", "RRS", "m", None), ("a-l1a.nc", "L1A", None, None, None)])
    assert found == ["l1a", "l2a_rrs_m"] and (tmp_path / "out" / "l1a.webp").is_file()
