"""RGBs of the products as recorded, without map projection: ``python -m portal.swaths``.

``<reports>/swaths/<profile>/<capture>/<product>.webp`` for L1A, RRS and RHOS products (the L1C's is the capture's own
``images/rgb.webp``), ``<product>_map.webp`` the same in the place and size of the capture's ``images/map.webp``, and the list ``<reports>/swaths.json``. In the HYPSO servers' orientation; masked pixels transparent;
each colour stretched between its 2nd and 98th percentile. Made again only when the products changed.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import sqlite3
from pathlib import Path

import netCDF4
import numpy as np

from portal.build.variants import main_l1c, preferred, variants, versions
from portal.common.paths import report_dir
from portal.common import config

RGB_NM = (640.0, 560.0, 480.0)
PREFIX = {"RRS": "Rrs", "RHOS": "rhos"}
FILE, FOLDER, VERSION = "swaths.json", "swaths", 2


def _wavelengths(ds, prefix):
    return [(float(getattr(v, "wavelength", getattr(v, "radiation_wavelength", np.nan))), n) for n, v in ds.variables.items() if n.startswith(prefix + "_")]


def _nearest(bands):
    """The names of the bands nearest to RGB_NM; bands: (wavelength, name)."""
    bands = [b for b in bands if np.isfinite(b[0])]
    return [min(bands, key=lambda b: abs(b[0] - nm)) for nm in RGB_NM]


def stretch(rgb: np.ndarray) -> np.ndarray:
    """(lines, samples, 3) to RGBA bytes."""
    ok = np.isfinite(rgb).all(axis=-1)
    out = np.zeros((*rgb.shape[:2], 4), np.uint8)
    if ok.any():
        low, high = np.percentile(rgb[ok], [2, 98], axis=0)
        scaled = np.clip((np.where(ok[..., None], rgb, 0) - low) / np.maximum(high - low, 1e-12), 0, 1) ** (1 / 1.4)
        out[..., :3] = np.round(scaled * 255)
        out[..., 3] = np.where(ok, 255, 0)
    out[~ok] = 0
    return out


def as_recorded(rgba: np.ndarray) -> np.ndarray:
    """Transposed and flipped as on the HYPSO servers."""
    return np.ascontiguousarray(rgba.transpose(1, 0, 2)[::-1])


def map_index(lat, lon, corners, alpha) -> np.ndarray:
    """For every cell of the map picture (Web Mercator between its corners) the nearest swath pixel, -1 outside the swath
    (where the picture is transparent)."""
    from scipy.spatial import cKDTree
    rows, cols = alpha.shape
    (west, north), (east, _), (_, south), _ = corners
    y = lambda v: np.arcsinh(np.tan(np.radians(v)))  # noqa: E731
    x_of = lambda v: np.radians((v - west + 180) % 360 - 180)  # noqa: E731   across the date line
    ok = np.isfinite(lat) & np.isfinite(lon)
    tree = cKDTree(np.column_stack([x_of(lon[ok]), y(lat[ok])]))
    width = np.radians((east - west) % 360)
    r, c = np.nonzero(alpha > 0)
    gx = (c + 0.5) / cols * width
    gy = y(north) + (r + 0.5) / rows * (y(south) - y(north))
    index = np.full(alpha.shape, -1)
    index[r, c] = np.flatnonzero(ok.ravel())[tree.query(np.column_stack([gx, gy]))[1]]
    return index


def on_map(rgba: np.ndarray, index: np.ndarray) -> np.ndarray:
    out = rgba.reshape(-1, 4)[np.maximum(index, 0)]
    out[index < 0] = 0
    return out


def map_grid(folder: Path, l1c: Path, images: Path | None = None):
    """The index for this capture's map picture (in ``images``, default its images/: another georeferencing version's
    images/<kind>/); None without one."""
    from PIL import Image
    images = Path(images or Path(folder) / "images")
    try:
        corners = json.loads((images / "images.json").read_text())["map"]["corners"]
        alpha = np.asarray(Image.open(images / "map.webp").convert("RGBA"))[..., 3]
        with netCDF4.Dataset(l1c) as ds:
            lat, lon = (np.ma.filled(ds[k][:].astype(float), np.nan) for k in ("latitude", "longitude"))
    except (OSError, ValueError, KeyError, IndexError):
        return None
    return map_index(lat, lon, corners, alpha)


def rgb_of(path: Path, prefix: str) -> np.ndarray | None:
    with netCDF4.Dataset(path) as ds:
        bands = _wavelengths(ds, prefix)
        if len(bands) < 3:
            return None
        image = np.stack([np.ma.filled(ds[n][:].astype(float), np.nan) for _, n in _nearest(bands)], -1)
        if "pixel_flags" in ds.variables and prefix != "rhot":
            image[~np.isfinite(image).all(-1)] = np.nan
    return image


def rgb_of_l1a(l1a: Path, l1c: Path) -> np.ndarray | None:
    """Counts of the bands nearest to RGB_NM. An L1A with a variable per band (dn_<nm>, since 2026-12) states its
    wavelengths; an older one has one cube (products/dn), read with the wavelengths of the L1C (same band order)."""
    with netCDF4.Dataset(l1a) as ds:
        own = _wavelengths(ds, "dn")
        if own:
            return np.stack([np.ma.filled(np.ma.asarray(ds[n][:], float), np.nan) for _, n in _nearest(own)], -1)
    with netCDF4.Dataset(l1c) as ds:
        bands = _wavelengths(ds, "rhot")
        index = {n: i for i, (_, n) in enumerate(bands)}
        chosen = [index[n] for _, n in _nearest(bands)]
    with netCDF4.Dataset(l1a) as ds:
        cube = ds["products/dn"]
        if cube.shape[-1] != len(bands):
            return None
        return np.stack([np.asarray(cube[..., i], float) for i in chosen], -1)


def save(image: np.ndarray, path: Path) -> None:
    from PIL import Image
    path.parent.mkdir(parents=True, exist_ok=True)
    new = path.with_name(f".{path.name}.{os.getpid()}")
    Image.fromarray(image).save(new, "WEBP", quality=82)
    new.replace(path)


def make(folder: Path, target: Path, products, images: Path | None = None) -> list[str]:
    """The product keys that have an image; products: (file, level, group, method, label). images: the images folder of
    the georeferencing version these products are of (default the capture's images/)."""
    folder, done = Path(folder), []
    products = preferred(products)
    l1c = main_l1c(folder, products, images)
    grid = map_grid(folder, folder / l1c, images) if l1c else None
    for file, level, group, method, _label in products:
        try:
            if level == "L1A" and l1c:
                key, image = "l1a", rgb_of_l1a(folder / file, folder / l1c)
            elif level == "L2A" and group in PREFIX:
                key, image = f"l2a_{group.lower()}_{method}", rgb_of(folder / file, PREFIX[group])
            else:
                continue
            if image is not None and np.isfinite(image).any():
                rgba = stretch(image)
                save(as_recorded(rgba), target / f"{key}.webp")
                if grid is not None:
                    save(on_map(rgba, grid), target / f"{key}_map.webp")
                done.append(key)
        except (OSError, KeyError, IndexError) as error:
            print(f"{folder.name} {file}: {type(error).__name__}: {error}", flush=True)
    return sorted(done)


def update(catalog: Path, reports: Path) -> tuple[int, int]:
    path = Path(reports) / FILE
    try:
        known = json.loads(path.read_text())
        known = known["captures"] if known.get("version") == VERSION else {}
    except (OSError, ValueError, KeyError):
        known = {}
    db = sqlite3.connect(f"file:{Path(catalog) / 'catalog.sqlite'}?mode=ro", uri=True)
    rows = db.execute("SELECT DISTINCT d.capture, d.folder FROM dataset_captures d JOIN products p ON p.folder = d.folder AND p.level = 'L1C'").fetchall()
    out, made, kept = {}, 0, 0
    for capture, folder in rows:
        target = report_dir(Path(reports) / FOLDER, folder, capture)
        if target is None:
            continue
        products = db.execute("SELECT file, level, grp, method, label, size, sha256 FROM products WHERE folder = ? AND file LIKE '%.nc' ORDER BY file", (folder,)).fetchall()
        mark = hashlib.sha256(json.dumps(products).encode()).hexdigest()[:16]
        old = known.get(capture)
        if old and old["mark"] == mark and all((target / f"{k}.webp").is_file() for k in old["products"]) \
                and all((target / v / f"{k}.webp").is_file() for v, g in old.get("geo", {}).items() for k in g["products"]):
            out[capture], kept = old, kept + 1
            continue
        if (Path(folder) / ".lock").exists():
            continue
        out[capture] = {"mark": mark}
        for v, (images, items) in versions(folder, [p[:5] for p in products]).items():   # TODO 164: each georeferencing
            made_keys = make(folder, target / v if v else target, items, images)
            labels = {f"l2a_{g.lower()}_{m}": lab for (lv, g, m), lab in variants(items).items() if lv == "L2A" and g}
            entry = {"products": made_keys, **({"variants": {k: x for k, x in labels.items() if k in made_keys}} if labels else {})}
            if v:
                out[capture].setdefault("geo", {})[v] = entry
            else:
                out[capture].update(entry)
        made += 1
        _write(path, out)
    db.close()
    _write(path, out)
    return made, kept


def _write(path: Path, captures: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    new = path.with_name(f".{FILE}.{os.getpid()}")
    new.write_text(json.dumps({"version": VERSION, "captures": captures}))
    new.replace(path)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    args = parser.parse_args(argv)
    made, kept = update(args.catalog.expanduser(), args.reports.expanduser())
    print(f"swath RGBs of {made} captures made, {kept} there")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
