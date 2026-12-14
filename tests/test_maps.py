import sys
from pathlib import Path

import matplotlib
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

from reports.figures import geo_imshow, make_rgb  # noqa: E402


def swath(lines=120, samples=200):
    """A swath flying south and tilted, stored rotated and flipped against north like a real one."""
    i, j = np.mgrid[0:lines, 0:samples] / 100.0
    return 45.0 - 2.0 * i + 0.4 * j, 12.0 - 1.0 * j - 0.5 * i


def test_known_points_are_where_their_coordinates_say():
    lat, lon = swath()
    values = np.zeros(lat.shape)
    fig, ax = plt.subplots()
    im = geo_imshow(ax, values, lat, lon)
    for line, sample in ((5, 5), (5, 190), (110, 10), (115, 190), (60, 100)):
        values[:] = 0
        values[line - 2:line + 3, sample - 2:sample + 3] = 1
        im = geo_imshow(ax, values, lat, lon)
        west, east, south, north = im.get_extent()
        rows, cols = np.nonzero(np.asarray(im.get_array().filled(0)) == 1)
        n, m = im.get_array().shape
        x, y = west + (cols.mean() + 0.5) / m * (east - west), south + (rows.mean() + 0.5) / n * (north - south)
        assert abs(x - lon[line, sample]) < 0.02 and abs(y - lat[line, sample]) < 0.02
    plt.close(fig)


def test_outside_the_swath_is_empty():
    lat, lon = swath()
    fig, ax = plt.subplots()
    im = geo_imshow(ax, np.ones(lat.shape), lat, lon)
    assert 0.1 < np.ma.getmaskarray(im.get_array()).mean() < 0.9
    rgb = geo_imshow(ax, np.ones((*lat.shape, 3)), lat, lon)
    assert set(np.unique(np.asarray(rgb.get_array())[..., 3])) == {0.0, 1.0}
    plt.close(fig)


def test_masked_pixels_are_black():
    cube = np.random.default_rng(1).random((20, 20, 3))
    cube[:5, :5, 1] = np.nan
    for vmax in (None, 1.0):
        rgb = make_rgb(cube.copy(), np.array([480.0, 560.0, 640.0]), 640, 560, 480, vmax=vmax)
        assert (rgb[:5, :5] == 0).all() and rgb[10:].max() > 0
