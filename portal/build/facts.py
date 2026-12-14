"""Quick facts of every processed capture, read from its products: ``python -m portal.facts`` writes ``<reports>/facts.json``.

Each pixel is counted once: corrupted, else cloud, else land, else saturated, else water (no flag set, key ``clear_water``). ``usable`` is that water as
a share of what is not land. A capture is read again only when its products changed. Takes a few seconds per capture.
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
from portal.common import config

FILE, VERSION = "facts.json", 1
ORDER = ("corrupted", "cloud", "land", "saturated")
META = {"bands": "bands", "gsd_across": "gsd_across_m", "gsd_along": "gsd_along_m", "area": "area_km2", "exposure": "exposure_ms",
        "framerate": "framerate", "off_nadir": "off_nadir"}


def composition(flags, masks, meanings) -> dict:
    """Shares of the capture (0 to 1), every pixel once."""
    bits = dict(zip(str(meanings).split(), np.atleast_1d(masks)))
    left, out = np.ones(flags.shape, bool), {}
    for name in ORDER:
        here = left & ((flags & int(bits.get(name, 0))) != 0)
        out[name] = float(here.mean())
        left &= ~here
    out["clear_water"] = float(left.mean())
    return out


def _band(ds, prefix, target):
    names = [(abs(float(getattr(v, "wavelength", getattr(v, "radiation_wavelength", np.nan))) - target), n)
             for n, v in ds.variables.items() if n.startswith(prefix + "_")]
    names = [x for x in names if np.isfinite(x[0])]
    return np.ma.filled(ds[min(names)[1]][:].astype(float), np.nan) if names else None


def _spread(values) -> dict | None:
    values = values[np.isfinite(values)]
    if values.size < 10:
        return None
    low, mid, high = np.percentile(values, [5, 50, 95])
    return {"median": float(f"{mid:.4g}"), "p5": float(f"{low:.4g}"), "p95": float(f"{high:.4g}"), "pixels": int(values.size)}


def facts_of(folder: Path, products, images: Path | None = None) -> dict:
    """products: (file, level, group, method, label) of the folder; images: their georeferencing version's images folder."""
    out: dict = {"coverage": {}, "water": {}}
    folder, found = Path(folder), variants(products)
    products = preferred(products)
    if found:                                    # the methods whose numbers come from a variant (unmasked ...)
        out["variants"] = {m: lab for (lv, g, m), lab in found.items() if lv == "L2A"}
    l1c = main_l1c(folder, products, images)
    with netCDF4.Dataset(folder / l1c) as ds:
        v = ds["pixel_flags"]
        flags = np.ma.filled(v[:], 0).astype(np.uint32)
        out["composition"] = composition(flags, v.flag_masks, v.flag_meanings)
        out["lines"], out["samples"] = map(int, flags.shape)
        out["bands"] = sum(n.startswith("rhot_") for n in ds.variables)
    c = out["composition"]
    water = 1 - c["land"]
    out["usable"] = c["clear_water"] / water if water > 0.001 else None
    out["clear_pixels"] = int(round(c["clear_water"] * flags.size))
    for file, level, group, method, _ in products:
        if level == "L2A" and group in ("RRS", "RHOS"):
            with netCDF4.Dataset(folder / file) as ds:
                band = _band(ds, {"RRS": "Rrs", "RHOS": "rhos"}[group], 560)
                if band is not None and out["clear_pixels"]:
                    v = ds["pixel_flags"]
                    good = np.isfinite(band) & (np.ma.filled(v[:], 0) == 0)
                    out["coverage"][method] = float(good.sum() / out["clear_pixels"])
                aod = _band(ds, "aod", 560) if group == "RRS" else None
                if aod is not None and (s := _spread(aod[np.isfinite(band)])):
                    out["water"]["aod_560"] = s
        elif level == "L2B" and group == "BGC":
            with netCDF4.Dataset(folder / file) as ds:
                for name in ("chlor_a_yoc", "tsm_yoc"):
                    if name in ds.variables:
                        s = _spread(np.ma.filled(ds[name][:].astype(float), np.nan).ravel())
                        if s:
                            out["water"][name] = {**s, "units": getattr(ds[name], "units", "")}
    for path in sorted((folder / "input").glob("*-meta.json")):
        try:
            meta = json.loads(path.read_text())
        except (OSError, ValueError):
            continue
        for key, name in META.items():
            if key != "bands" and isinstance(meta.get(key), (int, float)):
                out[name] = float(f"{meta[key]:.5g}")
        break
    return out


def update(catalog: Path, reports: Path) -> tuple[int, int]:
    """(read, failed)."""
    path = Path(reports) / FILE
    try:
        known = json.loads(path.read_text())
        known = known["captures"] if known.get("version") == VERSION else {}
    except (OSError, ValueError, KeyError):
        known = {}
    db = sqlite3.connect(f"file:{Path(catalog) / 'catalog.sqlite'}?mode=ro", uri=True)
    rows = db.execute("SELECT DISTINCT d.capture, d.folder FROM dataset_captures d JOIN products p ON p.folder = d.folder AND p.level = 'L1C'").fetchall()
    captures, read, failed = {}, 0, 0
    for capture, folder in rows:
        products = db.execute("SELECT file, level, grp, method, label, size, sha256 FROM products WHERE folder = ? AND file LIKE '%.nc' ORDER BY file", (folder,)).fetchall()
        mark = hashlib.sha256(json.dumps(products).encode()).hexdigest()[:16]
        old = known.get(capture)
        if old and old.get("mark") == mark:
            captures[capture] = old
            continue
        if (Path(folder) / ".lock").exists():
            continue
        try:
            vs = versions(folder, [p[:5] for p in products])                 # TODO 164: each georeferencing version's
            geo = {v: facts_of(folder, items, images) for v, (images, items) in vs.items() if v}
            captures[capture] = {"mark": mark, **facts_of(folder, vs[""][1], vs[""][0]), **({"geo": geo} if geo else {})}
            read += 1
        except Exception as error:  # noqa: BLE001  one unreadable capture must not stop the others
            failed += 1
            print(f"{capture}: {type(error).__name__}: {error}", flush=True)
    db.close()
    path.parent.mkdir(parents=True, exist_ok=True)
    new = path.with_name(f".{FILE}.{os.getpid()}")
    new.write_text(json.dumps({"version": VERSION, "captures": captures}, allow_nan=False))
    new.replace(path)
    return read, failed


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    args = parser.parse_args(argv)
    read, failed = update(args.catalog.expanduser(), args.reports.expanduser())
    print(f"facts of {read} captures read, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
