"""RGBs of the products as recorded, without map projection: ``python -m portal.swaths``.

``<reports>/swaths/<profile>/<capture>/<product>.webp`` for L1A, RRS and RHOS products (the L1C's is the capture's own
``images/rgb.webp``), and the list ``<reports>/swaths.json``. In the HYPSO servers' orientation; masked pixels transparent;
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

from portal.reports import report_dir

RGB_NM = (640.0, 560.0, 480.0)
PREFIX = {"RRS": "Rrs", "RHOS": "rhos"}
FILE, FOLDER, VERSION = "swaths.json", "swaths", 1


def _wavelengths(ds, prefix):
    return [(float(getattr(v, "wavelength", getattr(v, "radiation_wavelength", np.nan))), n) for n, v in ds.variables.items() if n.startswith(prefix + "_")]


def _nearest(bands):
    """The names of the bands nearest to RGB_NM; bands: (wavelength, name)."""
    bands = [b for b in bands if np.isfinite(b[0])]
    return [min(bands, key=lambda b: abs(b[0] - nm)) for nm in RGB_NM]


def stretch(rgb: np.ndarray) -> np.ndarray:
    """(lines, samples, 3) to RGBA bytes, transposed and flipped as on the HYPSO servers."""
    ok = np.isfinite(rgb).all(axis=-1)
    out = np.zeros((*rgb.shape[:2], 4), np.uint8)
    if ok.any():
        low, high = np.percentile(rgb[ok], [2, 98], axis=0)
        scaled = np.clip((np.where(ok[..., None], rgb, 0) - low) / np.maximum(high - low, 1e-12), 0, 1) ** (1 / 1.4)
        out[..., :3] = np.round(scaled * 255)
        out[..., 3] = np.where(ok, 255, 0)
    out[~ok] = 0
    return np.ascontiguousarray(out.transpose(1, 0, 2)[::-1])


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
    """Counts of the bands whose wavelengths the L1C of the same capture states (same band order)."""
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


def make(folder: Path, target: Path, products) -> list[str]:
    """The product keys that have an image; products: (file, level, group, method, label)."""
    folder, done = Path(folder), []
    l1c = next((f for f, level, _, _, label in products if level == "L1C" and not label), None)
    for file, level, group, method, _label in products:
        try:
            if level == "L1A" and l1c:
                key, image = "l1a", rgb_of_l1a(folder / file, folder / l1c)
            elif level == "L2A" and group in PREFIX:
                key, image = f"l2a_{group.lower()}_{method}", rgb_of(folder / file, PREFIX[group])
            else:
                continue
            if image is not None and np.isfinite(image).any():
                save(stretch(image), target / f"{key}.webp")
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
        if old and old["mark"] == mark and all((target / f"{k}.webp").is_file() for k in old["products"]):
            out[capture], kept = old, kept + 1
            continue
        if (Path(folder) / ".lock").exists():
            continue
        out[capture] = {"mark": mark, "products": make(folder, target, [p[:5] for p in products])}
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
    parser.add_argument("--catalog", type=Path, default=Path("~/HYPSO/catalog"))
    parser.add_argument("--reports", type=Path, default=Path("~/HYPSO/reports"))
    args = parser.parse_args(argv)
    made, kept = update(args.catalog.expanduser(), args.reports.expanduser())
    print(f"swath RGBs of {made} captures made, {kept} there")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
