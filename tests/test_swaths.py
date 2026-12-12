import netCDF4
import numpy as np

from portal.build.swaths import as_recorded, make, map_index, on_map, stretch


def test_orientation_and_mask():
    rgb = np.random.default_rng(0).random((4, 6, 3))
    rgb[0, 1] = np.nan
    out = as_recorded(stretch(rgb))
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


def test_map_puts_pixels_where_their_coordinates_say():
    i, j = np.mgrid[0:40, 0:60]
    for lon0 in (10.0, 179.5):                                      # also across the date line
        lat, lon = 45.0 - 0.02 * i, (lon0 + 0.02 * j + 180) % 360 - 180
        corners = [[lon0, 45.0], [(lon0 + 1.2 + 180) % 360 - 180, 45.0], [(lon0 + 1.2 + 180) % 360 - 180, 44.2], [lon0, 44.2]]
        alpha = np.full((80, 120), 255)
        alpha[:, :6] = 0
        index = map_index(lat, lon, corners, alpha)
        assert (index[:, :6] == -1).all()
        pixel = index[40, 60]
        assert abs(pixel // 60 - 20) <= 1 and abs(pixel % 60 - 30) <= 1
        rgba = np.zeros((40, 60, 4), np.uint8)
        rgba[..., 3] = 255
        assert (on_map(rgba, index)[..., 3] == np.where(alpha > 0, 255, 0)).all()


def test_l1a_with_a_variable_per_band(tmp_path):
    """The L1A layout since 2026-12: dn_<nm> variables that state their wavelength, no products/dn cube."""
    from portal.build.swaths import rgb_of_l1a
    with netCDF4.Dataset(tmp_path / "a.L1C.nc", "w") as ds:
        ds.createDimension("y", 3), ds.createDimension("x", 4)
        v = ds.createVariable("rhot_560", "f4", ("y", "x")); v[:] = 0.1; v.wavelength = 560.0
    with netCDF4.Dataset(tmp_path / "a.L1A.nc", "w") as ds:
        ds.createDimension("lines", 3), ds.createDimension("samples", 4)
        for nm in (480, 560, 640, 700):
            v = ds.createVariable(f"dn_{nm}", "u2", ("lines", "samples")); v[:] = nm; v.wavelength = float(nm)
    rgb = rgb_of_l1a(tmp_path / "a.L1A.nc", tmp_path / "a.L1C.nc")
    assert rgb.shape == (3, 4, 3) and len(set(rgb[0, 0])) == 3
