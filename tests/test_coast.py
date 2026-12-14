"""The map's coast in the masks' values (portal.build.coast), on a made-up coastline."""
import numpy as np
import pytest

pytest.importorskip("pyogrio")
import pyogrio.raw  # noqa: E402
import shapely  # noqa: E402

from portal.build import coast  # noqa: E402


@pytest.fixture
def land(tmp_path):
    p = tmp_path / "land.gpkg"   # land west of 10 E
    pyogrio.raw.write(p, geometry=np.array([shapely.to_wkb(shapely.box(8.0, 55.0, 10.0, 60.0))], dtype=object), field_data=[], fields=[],
                      geometry_type="Polygon", crs="EPSG:4326", layer="land", driver="GPKG")
    return p


def test_signed_distance_across_the_coast(land):
    c = coast.codes([[9.5, 58.0], [10.5, 58.0], [10.5, 57.5], [9.5, 57.5]], (50, 100), land).astype(int) - coast.ZERO
    assert c[25, 49] == 1 and c[25, 50] == -1 and c[25, 40] == 10 and c[25, 59] == -10
    assert (c[:, :50] > 0).all() and (c[:, 50:] < 0).all()


def test_open_sea_and_held_to_the_most(land):
    assert np.unique(coast.codes([[20, 58], [21, 58], [21, 57.5], [20, 57.5]], (10, 10), land)).tolist() == [coast.ZERO - coast.MOST]


def test_put_keeps_the_flags_and_the_outside(land):
    rgba = np.zeros((4, 4, 4), np.uint8); rgba[..., 1] = 5; rgba[:2, ..., 3] = 255
    out = coast.put(rgba, np.full((4, 4), 70, np.uint8))
    assert (out[..., 1] == 5).all() and (out[:2, :, 0] == 70).all() and (out[2:, :, 0] == 0).all()
