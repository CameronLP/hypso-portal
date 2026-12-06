"""Pictures of products (chlorophyll-a, Rrs ...) with fixed colour scales, as alternatives to the RGBs: ``python -m portal.renders [--most N]``.

``<reports>/swaths/<profile>/<capture>/f_<field>.webp`` as recorded and ``f_<field>_map.webp`` in the place and size of the capture's
``images/map.webp``; the fields with their scales and who has them in ``<reports>/renders.json``. A field has the same scale in every capture,
so that captures can be compared; values outside it have the colour of its end. Pixels without a value are transparent. Made again
only when the products changed. Only reads the library.

Beside every map picture ``f_<field>_map.v.png`` holds the values themselves, for the readout under the mouse and the filters in the
browser: a lossless PNG whose red and green bytes are the value as a half-precision float (big-endian), or for masks and quality
flags their bits as an unsigned 16-bit integer; alpha 0 where there is no value (outside the swath, or not a number).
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

from portal.build.variants import preferred, variants
from portal.common.paths import report_dir
from portal.build.swaths import FOLDER, _wavelengths, as_recorded, map_grid, on_map, save
from portal.common import config

FILE, VERSION = "renders.json", 1
VALUES = 2                    # the .v.png beside the map pictures (1), the statistics (2); captures made before are made again, a few each time
STATS, BINS = "stats.json", 24   # per capture and field, for the filters: a histogram on the field's scale (BINS inside, one below, one above)
# key: title, heading, level, group, method, variable or (prefix, nm), units, logarithmic, lowest, highest, colour map
FIELDS = {
    "chl_yoc": ("Chlorophyll-a (YOC)", "Water", "L2B", "BGC", "ocsmart", "chlor_a_yoc", "mg m⁻³", True, 0.1, 30, "viridis"),
    "chl_oci": ("Chlorophyll-a (OCI)", "Water", "L2B", "BGC", "ocsmart", "chlor_a_oci", "mg m⁻³", True, 0.1, 30, "viridis"),
    "tsm_yoc": ("Suspended matter (YOC)", "Water", "L2B", "BGC", "ocsmart", "tsm_yoc", "g m⁻³", True, 0.1, 50, "YlOrBr"),
    "adg_443": ("Absorption of detritus and gelbstoff, 443 nm", "Water", "L2B", "IOP", "ocsmart", ("adg", 443), "m⁻¹", True, 0.01, 3, "copper"),
    "aph_443": ("Absorption of phytoplankton, 443 nm", "Water", "L2B", "IOP", "ocsmart", ("aph", 443), "m⁻¹", True, 0.003, 1, "viridis"),
    "bbp_555": ("Particle backscatter, 555 nm", "Water", "L2B", "IOP", "ocsmart", ("bbp", 555), "m⁻¹", True, 0.0005, 0.1, "magma"),
    "rrs_443": ("Rrs 443 nm, OC-SMART", "Reflectance", "L2A", "RRS", "ocsmart", ("Rrs", 443), "sr⁻¹", False, 0, 0.015, "cividis"),
    "rrs_490": ("Rrs 490 nm, OC-SMART", "Reflectance", "L2A", "RRS", "ocsmart", ("Rrs", 490), "sr⁻¹", False, 0, 0.015, "cividis"),
    "rrs_560": ("Rrs 560 nm, OC-SMART", "Reflectance", "L2A", "RRS", "ocsmart", ("Rrs", 560), "sr⁻¹", False, 0, 0.02, "cividis"),
    "rrs_665": ("Rrs 665 nm, OC-SMART", "Reflectance", "L2A", "RRS", "ocsmart", ("Rrs", 665), "sr⁻¹", False, 0, 0.01, "cividis"),
    "rrs_443_polymer": ("Rrs 443 nm, POLYMER", "Reflectance", "L2A", "RRS", "polymer", ("Rrs", 443), "sr⁻¹", False, 0, 0.015, "cividis"),
    "rrs_490_polymer": ("Rrs 490 nm, POLYMER", "Reflectance", "L2A", "RRS", "polymer", ("Rrs", 490), "sr⁻¹", False, 0, 0.015, "cividis"),
    "rrs_560_polymer": ("Rrs 560 nm, POLYMER", "Reflectance", "L2A", "RRS", "polymer", ("Rrs", 560), "sr⁻¹", False, 0, 0.02, "cividis"),
    "rrs_665_polymer": ("Rrs 665 nm, POLYMER", "Reflectance", "L2A", "RRS", "polymer", ("Rrs", 665), "sr⁻¹", False, 0, 0.01, "cividis"),
    "rrs_443_acolite": ("Rrs 443 nm, ACOLITE", "Reflectance", "L2A", "RRS", "acolite", ("Rrs", 443), "sr⁻¹", False, 0, 0.015, "cividis"),
    "rrs_490_acolite": ("Rrs 490 nm, ACOLITE", "Reflectance", "L2A", "RRS", "acolite", ("Rrs", 490), "sr⁻¹", False, 0, 0.015, "cividis"),
    "rrs_560_acolite": ("Rrs 560 nm, ACOLITE", "Reflectance", "L2A", "RRS", "acolite", ("Rrs", 560), "sr⁻¹", False, 0, 0.02, "cividis"),
    "rrs_665_acolite": ("Rrs 665 nm, ACOLITE", "Reflectance", "L2A", "RRS", "acolite", ("Rrs", 665), "sr⁻¹", False, 0, 0.01, "cividis"),
    "chl_polymer": ("Chlorophyll-a (POLYMER)", "Water", "L2B", "BGC", "polymer", "chla", "mg m⁻³", True, 0.1, 30, "viridis"),
    "rhos_560_dps": ("Surface reflectance 560 nm, DPS", "Reflectance", "L2A", "RHOS", "dps", ("rhos", 560), "1", False, 0, 0.15, "cividis"),
    "rhos_560_machi": ("Surface reflectance 560 nm, MACHI", "Reflectance", "L2A", "RHOS", "machi", ("rhos", 560), "1", False, 0, 0.15, "cividis"),
    "aod_560": ("Aerosol optical depth, 560 nm", "Atmosphere and masks", "L2A", "RRS", "ocsmart", ("aod", 560), "1", False, 0, 0.5, "inferno"),
    "flags": ("Masks", "Atmosphere and masks", "L1C", None, None, "pixel_flags", "", False, 0, 0, ""),
    "q_ocsmart": ("Quality flags, OC-SMART", "Atmosphere and masks", "L2A", "RRS", "ocsmart", "ocsmart_l2_flags", "", False, 0, 0, ""),
    "q_polymer": ("Quality flags, POLYMER", "Atmosphere and masks", "L2A", "RRS", "polymer", "polymer_flags", "", False, 0, 0, ""),
    "q_acolite": ("Quality flags, ACOLITE", "Atmosphere and masks", "L2A", "RRS", "acolite", "acolite_l2_flags", "", False, 0, 0, ""),
}
# The bits of the quality flags: (name, bit, colour); the later wins in the picture. OC-SMART and ACOLITE do not name theirs in the
# file: OC-SMART's from OCSMART.py (one code per pixel, the last test that failed), ACOLITE's from its defaults (flag_exponent_*).
# POLYMER's are checked against the file's flag_meanings and flag_masks; a file that differs gets no picture.
QUALITY = {
    "q_ocsmart": [("invalid radiance", 1, "#b0159a"), ("sun or view angle too high", 4, "#6b4c9a"), ("land", 16, "#8a9a5b"),
                  ("negative Rayleigh-corrected reflectance", 1024, "#e4572e"), ("cloud", 64, "#f2f2f2"), ("outside the training range", 256, "#f4b400")],
    "q_polymer": [("CASE2", 1024, "#7fc8a9"), ("ANOMALY_RWMOD_BLUE", 4096, "#c9a0dc"), ("INCONSISTENCY", 2048, "#f4b400"),
                  ("HIGH_AIR_MASS", 128, "#6b4c9a"), ("THICK_AEROSOL", 64, "#d98b5f"), ("EXTERNAL_MASK", 512, "#999999"),
                  ("EXCEPTION", 32, "#e4572e"), ("OUT_OF_BOUNDS", 16, "#ff8c69"), ("L1_INVALID", 4, "#b0159a"),
                  ("CLOUD_BASE", 2, "#f2f2f2"), ("LAND", 1, "#8a9a5b")],
    "q_acolite": [("mixed pixel", 32, "#c9a0dc"), ("negative water reflectance", 8, "#e4572e"), ("cirrus", 2, "#d9d9f2"),
                  ("high TOA reflectance", 4, "#f2f2f2"), ("DEM shadow", 64, "#555555"), ("non-water (SWIR)", 1, "#8a9a5b"),
                  ("outside the scene", 16, "#b0159a")],
}
GOOD = "#2b7bba"
MASKS = {"land": "#8a9a5b", "cloud": "#f2f2f2", "saturated": "#e4572e", "corrupted": "#b0159a"}             # the later wins
WATER = "#2b7bba"


def colours(name: str) -> np.ndarray:
    import matplotlib
    return np.round(matplotlib.colormaps[name](np.linspace(0, 1, 256))[:, :3] * 255).astype(np.uint8)


def hexes(table: np.ndarray, n: int = 17) -> list[str]:
    return ["#%02x%02x%02x" % tuple(table[i]) for i in np.round(np.linspace(0, 255, n)).astype(int)]


def shade(values: np.ndarray, log: bool, low: float, high: float, table: np.ndarray) -> np.ndarray:
    """(lines, samples) to RGBA bytes; without a value (or not positive on a logarithmic scale) transparent."""
    ok = np.isfinite(values) & ((values > 0) if log else True)
    v = np.where(ok, values, low if not log else max(low, 1e-30))
    part = (np.log(v / low) / np.log(high / low)) if log else (v - low) / (high - low)
    out = np.zeros((*values.shape, 4), np.uint8)
    out[..., :3] = table[np.round(np.clip(part, 0, 1) * 255).astype(int)]
    out[..., 3] = np.where(ok, 255, 0)
    out[~ok] = 0
    return out


def masks(ds) -> np.ndarray:
    """The flags as colours; their bits are read from the file."""
    v = ds["pixel_flags"]
    flags = np.ma.filled(v[:], 0).astype(np.int64)
    bits = dict(zip(str(v.flag_meanings).split(), (int(b) for b in np.atleast_1d(v.flag_masks))))
    rgb = lambda h: [int(h[i:i + 2], 16) for i in (1, 3, 5)]  # noqa: E731
    out = np.full((*flags.shape, 4), 255, np.uint8)
    out[..., :3] = rgb(WATER)
    for name, colour in MASKS.items():
        if name in bits:
            out[(flags & bits[name]) != 0, :3] = rgb(colour)
    return out


def quality(ds, key: str) -> tuple[np.ndarray, np.ndarray] | None:
    """The quality flags as colours, and their bits; None when the file's own names say otherwise."""
    v = ds[FIELDS[key][5]]
    if hasattr(v, "flag_meanings"):
        theirs = dict(zip(str(v.flag_meanings).split(), (int(b) for b in np.atleast_1d(v.flag_masks))))
        if any(theirs.get(name) != bit for name, bit, _ in QUALITY[key]):
            print(f"{key}: the file's flags differ from QUALITY, no picture", flush=True)
            return None
    flags = np.ma.filled(v[:], 0).astype(np.int64)
    rgb = lambda h: [int(h[i:i + 2], 16) for i in (1, 3, 5)]  # noqa: E731
    out = np.full((*flags.shape, 4), 255, np.uint8)
    out[..., :3] = rgb(GOOD)
    for _, bit, colour in QUALITY[key]:
        out[(flags & bit) != 0, :3] = rgb(colour)
    return out, flags


def flag_bits(ds) -> np.ndarray:
    """pixel_flags as the bits of MASKS' order (land 1, cloud 2, saturated 4, corrupted 8), whatever the file's own are."""
    v = ds["pixel_flags"]
    flags = np.ma.filled(v[:], 0).astype(np.int64)
    bits = dict(zip(str(v.flag_meanings).split(), (int(b) for b in np.atleast_1d(v.flag_masks))))
    out = np.zeros(flags.shape, np.int64)
    for i, name in enumerate(MASKS):
        if name in bits:
            out[(flags & bits[name]) != 0] |= 1 << i
    return out


def as_bytes(values: np.ndarray, integer: bool = False) -> np.ndarray:
    """Values to the RGBA of a ``.v.png``: half-precision floats or 16-bit integers in red and green, alpha 255 where there is one."""
    ok = np.ones(values.shape, bool) if integer else np.isfinite(values)
    if integer:
        h = np.clip(values, 0, 65535).astype(np.uint16)
    else:
        with np.errstate(over="ignore"):
            h = np.where(ok, values, 0).astype(np.float16).view(np.uint16)
    out = np.zeros((*values.shape, 4), np.uint8)
    out[..., 0], out[..., 1], out[..., 3] = h >> 8, h & 255, np.where(ok, 255, 0)
    return out


def edges(key: str) -> list[float]:
    """The bin edges of a field: BINS between its lowest and highest, logarithmic when its scale is."""
    _, _, _, _, _, _, _, log, low, high, _ = FIELDS[key]
    e = np.geomspace(low, high, BINS + 1) if log else np.linspace(low, high, BINS + 1)
    return [float(f"{x:.4g}") for x in e]


def summary(key: str, values: np.ndarray) -> dict:
    """What the filters need of a field in one capture: valid pixels, percentiles, the histogram (counts below, in BINS, above)."""
    v = values[np.isfinite(values)]
    if FIELDS[key][7]:
        v = v[v > 0]
    if not v.size:
        return {"n": 0}
    e = np.asarray(edges(key))
    counts = [int((v < e[0]).sum()), *np.histogram(np.clip(v, e[0], e[-1]), e)[0].tolist(), int((v > e[-1]).sum())]
    counts[1] -= counts[0]                                      # clipped: below and above were counted in the end bins too
    counts[-2] -= counts[-1]
    p10, p50, p90 = (float(f"{x:.4g}") for x in np.percentile(v, [10, 50, 90]))
    return {"n": int(v.size), "p10": p10, "p50": p50, "p90": p90, "h": counts}


def flag_summary(key: str, bits: np.ndarray) -> dict:
    """Of masks and quality flags: pixels, and how many have each flag."""
    names = [[n, 1 << i] for i, n in enumerate(MASKS)] if key == "flags" else [[n, b] for n, b, _ in QUALITY[key]]
    return {"n": int(bits.size), "f": {n: int(((bits & b) != 0).sum()) for n, b in names}}


def save_png(image: np.ndarray, path: Path) -> None:
    from PIL import Image
    new = path.with_name(f".{path.name}.{os.getpid()}")
    Image.fromarray(image, "RGBA").save(new, "PNG", compress_level=9)
    new.replace(path)


def values_of(ds, variable) -> np.ndarray | None:
    if not isinstance(variable, str):
        prefix, nm = variable
        bands = [b for b in _wavelengths(ds, prefix) if np.isfinite(b[0]) and abs(b[0] - nm) <= 6]
        if not bands:
            return None
        variable = min(bands, key=lambda b: abs(b[0] - nm))[1]
    return np.ma.filled(ds[variable][:].astype(float), np.nan) if variable in ds.variables else None


def make(folder: Path, target: Path, products, stats: dict | None = None) -> list[str]:
    """The fields that have a picture; products: (file, level, group, method, label). stats: filled with each field's summary."""
    folder, done = Path(folder), []
    products = preferred(products)
    l1c = next((f for f, level, _, _, label in products if level == "L1C" and not label), None)
    grid = map_grid(folder, folder / l1c) if l1c else None
    for file, level, group, method, label in products:
        wanted = {k: v for k, v in FIELDS.items() if (v[2], v[3], v[4]) == (level, group or None, method or None)} if not (level == "L1C" and label) else {}
        if not wanted:
            continue
        try:
            with netCDF4.Dataset(folder / file) as ds:
                for key, (_, _, _, _, _, variable, _, log, low, high, cmap) in wanted.items():
                    if key == "flags":
                        bits = flag_bits(ds)
                        rgba, raw, said = masks(ds), as_bytes(bits, True), flag_summary(key, bits)
                    elif key in QUALITY:
                        if FIELDS[key][5] not in ds.variables or not (got := quality(ds, key)):
                            continue
                        rgba, raw, said = got[0], as_bytes(got[1], True), flag_summary(key, got[1])
                    else:
                        values = values_of(ds, variable)
                        if values is None or not np.isfinite(values).any():
                            continue
                        rgba, raw, said = shade(values, log, low, high, colours(cmap)), as_bytes(values), summary(key, values)
                    save(as_recorded(rgba), target / f"f_{key}.webp")
                    if grid is not None:
                        save(on_map(rgba, grid), target / f"f_{key}_map.webp")
                        save_png(on_map(raw, grid), target / f"f_{key}_map.v.png")
                    done.append(key)
                    if stats is not None:
                        stats[key] = said
        except (OSError, KeyError, IndexError, ValueError, AttributeError) as error:
            print(f"{folder.name} {file}: {type(error).__name__}: {error}", flush=True)
    return [k for k in FIELDS if k in done]


def legend() -> dict:
    out = {k: {"title": t, "heading": h, "level": level, "group": group, "method": method, "units": u, "log": log, "min": low, "max": high, "stops": hexes(colours(cmap)) if cmap else []} for k, (t, h, level, group, method, _, u, log, low, high, cmap) in FIELDS.items()}
    out["flags"]["classes"] = [["water", WATER], *MASKS.items()]
    out["flags"]["bits"] = [[name, 1 << i] for i, name in enumerate(MASKS)]
    for key, bits in QUALITY.items():
        out[key]["classes"] = [["no flag", GOOD], *[[name, colour] for name, _, colour in bits]]
        out[key]["bits"] = [[name, bit] for name, bit, _ in bits]
    return out


def update(catalog: Path, reports: Path, most: int = 0) -> tuple[int, int, int]:
    """Made, there already, left for the next time."""
    path = Path(reports) / FILE
    try:
        known = json.loads(path.read_text())
        known = known["captures"] if known.get("version") == VERSION else {}
    except (OSError, ValueError, KeyError):
        known = {}
    try:                                                    # the statistics live in their own file, read only by the filters
        said = json.loads((Path(reports) / STATS).read_text())["captures"]
    except (OSError, ValueError, KeyError):
        said = {}
    known = {k: {**v, "stats": said[k]} if k in said else v for k, v in known.items()}
    db = sqlite3.connect(f"file:{Path(catalog) / 'catalog.sqlite'}?mode=ro", uri=True)
    rows = db.execute("SELECT DISTINCT d.capture, d.folder FROM dataset_captures d JOIN products p ON p.folder = d.folder AND p.level = 'L1C' ORDER BY d.capture").fetchall()
    out, made, kept, left = {}, 0, 0, 0
    rows.sort(key=lambda r: r[0].rsplit("_", 1)[-1], reverse=True)                       # the newest first
    for capture, folder in rows:
        target = report_dir(Path(reports) / FOLDER, folder, capture)
        if target is None:
            continue
        products = db.execute("SELECT file, level, grp, method, label, size, sha256 FROM products WHERE folder = ? AND file LIKE '%.nc' ORDER BY file", (folder,)).fetchall()
        mark = hashlib.sha256(json.dumps(products).encode()).hexdigest()[:16]
        old = known.get(capture)
        # fields added to FIELDS since (POLYMER, ACOLITE): tried once on captures that have their products
        wanted = sorted(k for k, v in FIELDS.items() if any((p[1], p[2], p[3]) == (v[2], v[3], v[4]) for p in preferred([q[:5] for q in products])))
        if old and old["mark"] == mark and old.get("values") == VALUES and set(wanted) <= set(old.get("tried", old["fields"])) and all((target / f"f_{k}.webp").is_file() for k in old["fields"]):
            out[capture], kept = old, kept + 1
            continue
        if (most and made >= most) or (Path(folder) / ".lock").exists():
            left += 1
            if old:
                out[capture] = old
            continue
        stats: dict = {}
        made_keys = make(folder, target, [p[:5] for p in products], stats)
        found = variants([p[:5] for p in products])
        labels = {k: found[(FIELDS[k][2], FIELDS[k][3], FIELDS[k][4])] for k in made_keys if k in FIELDS and (FIELDS[k][2], FIELDS[k][3], FIELDS[k][4]) in found}
        out[capture] = {"mark": mark, "fields": made_keys, "tried": wanted, "values": VALUES, "stats": stats, **({"variants": labels} if labels else {})}
        made += 1
        _write(path, {**{k: v for k, v in known.items() if k not in out}, **out})
    db.close()
    _write(path, out)
    return made, kept, left


def _write(path: Path, captures: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    stats = {"version": VALUES, "bins": BINS, "edges": {k: edges(k) for k, v in FIELDS.items() if v[10]},
             "captures": {k: v["stats"] for k, v in captures.items() if v.get("stats")}}
    for name, data in ((STATS, stats), (FILE, {"version": VERSION, "fields": legend(), "captures": {k: {x: y for x, y in v.items() if x != "stats"} for k, v in captures.items()}})):
        new = path.with_name(f".{name}.{os.getpid()}")
        new.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":") if name == STATS else None), encoding="utf-8")
        new.replace(path.with_name(name))


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--most", type=int, default=0, help="at most so many captures this time (0: all)")
    args = parser.parse_args(argv)
    made, kept, left = update(args.catalog.expanduser(), args.reports.expanduser(), args.most)
    print(f"pictures of products of {made} captures made, {kept} there, {left} left")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
