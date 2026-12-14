"""The coast from a map in the masks of the map pictures: ``python -m portal.build.coast [--force]``.

For the mosaics' "land (map)" and "water (map)", which leave out land or water by a map's coast, not by the ground
classifier's land mask (``pixel_flags``). The map is OpenStreetMap's land polygons (osmdata.openstreetmap.de,
land-polygons-split-4326, as a GeoPackage with its spatial index: ``ogr2ogr -f GPKG -nln land land_polygons.gpkg
land_polygons.shp``), in ``HYPSO_COAST`` or ``~/HYPSO/ancillary/osm_land/land_polygons.gpkg``.

Every cell of a capture's map picture (Web Mercator between the corners of ``images/images.json``) gets its signed distance
to the coast in cells, + on land, - at sea, held to +-63, plus 64: bits 8 to 14 of the masks' ``f_flags_map.v.png`` (the
classifier's flags are bits 0 to 3; 0 there: no coast known). The browser moves the coast by a margin from it, so a capture
placed a little off can be met halfway. The distance is taken on a grid wider by 64 cells, so that a coast just outside the
picture counts. ``portal.renders`` puts it in when it makes the masks; this pass puts it in those made before, and again
when the land polygons change (``coast.json`` keeps which are done, and with which file).
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

import numpy as np

from portal.common import config

PAD, MOST, ZERO, SHIFT = 64, 63, 64, 8
FILE = "coast.json"


def source() -> Path:
    return Path(os.environ.get("HYPSO_COAST") or "~/HYPSO/ancillary/osm_land/land_polygons.gpkg").expanduser()


def _mercator(lat):
    return np.arcsinh(np.tan(np.radians(np.clip(lat, -85.05, 85.05))))


def _land(path: Path, west: float, east: float, south: float, north: float):
    """The land polygons in the box, their longitudes from west on (across the date line: + 360)."""
    import pyogrio.raw
    import shapely
    boxes = [(west, south, east, north)] if east > west else [(west, south, 180.0, north), (-180.0, south, east, north)]
    geoms = []
    for k, box in enumerate(boxes):
        got = pyogrio.raw.read(path, bbox=box, read_geometry=True, columns=[])
        wkb = got[2]
        if wkb is None or not len(wkb):
            continue
        g = shapely.from_wkb(wkb)
        if k == 1:
            g = shapely.transform(g, lambda xy: xy + [360.0, 0.0])
        geoms.extend(g)
    return geoms


def codes(corners, shape, path: Path | None = None) -> np.ndarray:
    """(rows, cols) uint8: 64 + the signed distance to the coast in cells (+ land, - sea, held to +-63)."""
    from rasterio.features import rasterize
    from rasterio.transform import Affine
    from scipy.ndimage import distance_transform_edt
    import shapely
    rows, cols = shape
    (west, north), (east, _), (_, south), _ = corners
    width = (east - west) % 360 or 360.0
    dx, y0, dy = width / cols, _mercator(north), (_mercator(south) - _mercator(north)) / rows
    lat_of = lambda y: np.degrees(np.arctan(np.sinh(y)))  # noqa: E731
    w, e = west - PAD * dx, west + width + PAD * dx
    n, s = lat_of(y0 - PAD * dy), lat_of(y0 + (rows + PAD) * dy)
    geoms = _land(path or source(), max(-180.0, w) if width + 2 * PAD * dx < 360 else -180.0, ((e + 180) % 360) - 180, max(-85.05, s), min(85.05, n))
    out_shape = (rows + 2 * PAD, cols + 2 * PAD)
    if geoms:
        flat = [shapely.transform(g, lambda xy: np.column_stack([xy[:, 0], _mercator(xy[:, 1])])) for g in geoms]
        land = rasterize(((g, 1) for g in flat), out_shape=out_shape, transform=Affine(dx, 0, w, 0, dy, y0 - PAD * dy), fill=0, dtype="uint8", all_touched=False) > 0
    else:
        land = np.zeros(out_shape, bool)
    if land.all() or not land.any():
        signed = np.full(out_shape, MOST if land.all() else -MOST, float)
    else:
        signed = np.where(land, distance_transform_edt(land), -distance_transform_edt(~land))
    inner = signed[PAD:PAD + rows, PAD:PAD + cols]
    return (np.clip(np.round(inner), -MOST, MOST) + ZERO).astype(np.uint8)


def put(rgba: np.ndarray, code: np.ndarray) -> np.ndarray:
    """The coast in the red byte (bits 8 to 14) of a masks .v.png's RGBA, where it has a value."""
    out = rgba.copy()
    ok = out[..., 3] > 0
    out[..., 0] = np.where(ok, (out[..., 0] & 0x80) | code, out[..., 0])
    return out


def map_corners(folder: Path, images: Path | None = None):
    """The map picture's corners (images: another georeferencing version's images/<kind>/, default images/)."""
    try:
        return json.loads((Path(images or Path(folder) / "images") / "images.json").read_text())["map"]["corners"]
    except (OSError, ValueError, KeyError):
        return None


def stamp(path: Path | None = None) -> str:
    p = path or source()
    return f"{p.name}:{int(p.stat().st_mtime)}" if p.is_file() else ""


def update(catalog: Path, reports: Path, force: bool = False, most: int = 0) -> tuple[int, int, int]:
    """Puts the coast in every masks .v.png that has not got it from the land polygons as they are now."""
    import sqlite3
    from PIL import Image
    from portal.common.paths import report_dir
    from portal.build.swaths import FOLDER
    if not source().is_file():
        print(f"no land polygons at {source()}: nothing done")
        return 0, 0, 0
    now, path = stamp(), Path(reports) / FILE
    try:
        done = json.loads(path.read_text())
    except (OSError, ValueError):
        done = {}
    db = sqlite3.connect(f"file:{Path(catalog) / 'catalog.sqlite'}?mode=ro", uri=True)
    rows = db.execute("SELECT DISTINCT d.capture, d.folder FROM dataset_captures d JOIN products p ON p.folder = d.folder AND p.level = 'L1C'").fetchall()
    db.close()
    made = kept = failed = 0
    from portal.build.variants import GEOREF_KINDS
    todo = []
    for capture, folder in rows:
        target = report_dir(Path(reports) / FOLDER, folder, capture)
        if target is not None:          # the main pictures, and those of each other georeferencing version (TODO 164)
            todo += [(capture, folder, target, None)] + [(f"{capture}/{k}", folder, target / k, Path(folder) / "images" / k)
                                                          for k in GEOREF_KINDS if (target / k).is_dir()]
    for capture, folder, target, images in todo:
        v = target / "f_flags_map.v.png"
        if not v.is_file():
            continue
        mark = f"{now}:{int(v.stat().st_mtime)}"
        if not force and done.get(capture) == mark:
            kept += 1
            continue
        corners = map_corners(folder, images)
        try:
            rgba = np.asarray(Image.open(v).convert("RGBA"))
            if corners is None:
                raise ValueError("no map corners")
            new = v.with_name(f".{v.name}.{os.getpid()}")
            Image.fromarray(put(rgba, codes(corners, rgba.shape[:2]))).save(new, "PNG", optimize=True)
            new.replace(v)
            done[capture] = f"{now}:{int(v.stat().st_mtime)}"
            made += 1
        except Exception as error:  # noqa: BLE001   one capture's trouble never stops the others
            failed += 1
            print(f"{capture}: {type(error).__name__}: {error}", flush=True)
        if made and made % 50 == 0:
            _write(path, done)
        if most and made >= most:
            break
    _write(path, done)
    return made, kept, failed


def _write(path: Path, done: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    new = path.with_name(f".{FILE}.{os.getpid()}")
    new.write_text(json.dumps(done))
    new.replace(path)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--force", action="store_true", help="also those already done with these land polygons")
    parser.add_argument("--most", type=int, default=0, help="at most so many captures (default: all)")
    args = parser.parse_args(argv)
    made, kept, failed = update(args.catalog.expanduser(), args.reports.expanduser(), args.force, args.most)
    print(f"coast in {made} masks, {kept} already, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
