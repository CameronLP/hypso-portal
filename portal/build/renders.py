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

from portal.build.variants import main_l1c, preferred, variants, versions
from portal.common.paths import report_dir
from portal.build.swaths import FOLDER, _wavelengths, as_recorded, map_grid, on_map, save
from portal.common import config

FILE, VERSION = "renders.json", 1
VALUES = 2                    # the .v.png beside the map pictures (1), the statistics (2); captures made before are made again, a few each time
STATS, BINS = "stats.json", 24   # per capture and field, for the filters: a histogram on the field's scale (BINS inside, one below, one above)
PRODUCTS = Path(__file__).with_name("products.yaml")      # the pictures, from a setting (HYPSO_PORTAL_PRODUCTS: another file)


def setting(path=None) -> dict:
    """products.yaml as it is (HYPSO_PORTAL_PRODUCTS: another file)."""
    import yaml
    return yaml.safe_load(Path(path or os.environ.get("HYPSO_PORTAL_PRODUCTS") or PRODUCTS).read_text(encoding="utf-8"))


def kind_of(variable, kinds: dict) -> str | None:
    """The kind (products.yaml kinds) of a variable name, or of a band's prefix."""
    import re
    name = variable if isinstance(variable, str) else variable[0]
    return next((k for k, v in kinds.items() if v.get("variables") and re.search(v["variables"], name, re.I)), None)


def load_products(path=None) -> tuple[dict, dict]:
    """The pictures of products.yaml as FIELDS {key: (title, heading, level, group, method, variable or (prefix, nm), units,
    logarithmic, lowest, highest, colour map)} and QUALITY {key: [(name, bit, colour)]}; a picture with methods becomes one
    per method."""
    data = setting(path)
    names, scales = data.get("methods") or {}, data.get("scales") or {}
    fields, quality = {}, {}
    for p in data["pictures"]:
        for method in p.get("methods") or [p.get("method")]:
            name = names.get(method, method or "")
            key = (p.get("keys") or {}).get(method) or p["key"].format(method=method)
            if key in fields:
                raise ValueError(f"products.yaml: the key {key} twice")
            variable = p["variable"] if isinstance(p["variable"], str) else (p["variable"][0], float(p["variable"][1]))
            kind = p.get("kind")
            if kind in ("masks", "quality"):
                scale = {"units": "", "log": False, "min": 0, "max": 0, "colours": ""}
            else:
                if p.get("scale") not in scales:
                    raise ValueError(f"products.yaml: {key} has no scale (one of {', '.join(scales)})")
                scale = scales[p["scale"]]
            fields[key] = (p["title"].format(method=name), p["heading"], p["level"], p.get("group"), method, variable,
                           scale["units"], bool(scale["log"]), scale["min"], scale["max"], scale["colours"])
            if kind == "quality":
                quality[key] = [(n, int(b), c) for n, b, c in p["flags"]]
    if "flags" not in fields:
        raise ValueError("products.yaml: the masks picture (key flags) is needed")
    return fields, quality


FIELDS, QUALITY = load_products()
SETTING = setting()
KINDS, OVERVIEW = SETTING.get("kinds") or {}, SETTING.get("overview") or {}
KIND = {k: "masks" if k == "flags" else "quality" if k in QUALITY else kind_of(v[5], KINDS) for k, v in FIELDS.items()}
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


def make(folder: Path, target: Path, products, stats: dict | None = None, images: Path | None = None) -> list[str]:
    """The fields that have a picture; products: (file, level, group, method, label). stats: filled with each field's
    summary. images: the images folder of the georeferencing version these products are of (default images/)."""
    folder, done = Path(folder), []
    products = preferred(products)
    l1c = main_l1c(folder, products, images)
    grid = map_grid(folder, folder / l1c, images) if l1c else None
    for file, level, group, method, label in products:
        wanted = {k: v for k, v in FIELDS.items() if (v[2], v[3], v[4]) == (level, group or None, method or None)} if not (level == "L1C" and file != l1c) else {}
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
                        raw_map = on_map(raw, grid)
                        if key == "flags":
                            raw_map = with_coast(folder, raw_map, images)
                        save_png(raw_map, target / f"f_{key}_map.v.png")
                    done.append(key)
                    if stats is not None:
                        stats[key] = said
        except (OSError, KeyError, IndexError, ValueError, AttributeError) as error:
            print(f"{folder.name} {file}: {type(error).__name__}: {error}", flush=True)
    return [k for k in FIELDS if k in done]


def with_coast(folder: Path, rgba: np.ndarray, images: Path | None = None) -> np.ndarray:
    """The map's coast in the masks' values (portal.build.coast), when the land polygons are there."""
    from portal.build import coast
    corners = coast.map_corners(folder, images)
    if corners is None or not coast.source().is_file():
        return rgba
    try:
        return coast.put(rgba, coast.codes(corners, rgba.shape[:2]))
    except Exception as error:  # noqa: BLE001   the masks without it, as before
        print(f"{Path(folder).name}: no coast: {type(error).__name__}: {error}", flush=True)
        return rgba


def legend() -> dict:
    out = {k: {"title": t, "heading": h, "level": level, "group": group, "method": method, "kind": KIND.get(k), "units": u, "log": log, "min": low, "max": high, "stops": hexes(colours(cmap)) if cmap else []} for k, (t, h, level, group, method, _, u, log, low, high, cmap) in FIELDS.items()}
    out["flags"]["classes"] = [["water", WATER], *MASKS.items()]
    out["flags"]["bits"] = [[name, 1 << i] for i, name in enumerate(MASKS)]
    out["flags"]["coast"] = {"shift": 8, "mask": 127, "zero": 64}   # the map's coast (portal.build.coast): signed distance in cells, 0: none
    for key, bits in QUALITY.items():
        out[key]["classes"] = [["no flag", GOOD], *[[name, colour] for name, _, colour in bits]]
        out[key]["bits"] = [[name, bit] for name, bit, _ in bits]
    return out


def update(catalog: Path, reports: Path, most: int = 0, names=None, force: bool = False) -> tuple[int, int, int]:
    """Made, there already, left for the next time. names: only these captures; force: made again even when up to date."""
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
        if names and capture not in names:
            if capture in known:
                out[capture] = known[capture]
            continue
        target = report_dir(Path(reports) / FOLDER, folder, capture)
        if target is None:
            continue
        products = db.execute("SELECT file, level, grp, method, label, size, sha256 FROM products WHERE folder = ? AND file LIKE '%.nc' ORDER BY file", (folder,)).fetchall()
        mark = hashlib.sha256(json.dumps(products).encode()).hexdigest()[:16]
        old = known.get(capture)
        # fields added to FIELDS since (POLYMER, ACOLITE): tried once on captures that have their products
        wanted = sorted(k for k, v in FIELDS.items() if any((p[1], p[2], p[3]) == (v[2], v[3], v[4]) for p in preferred([q[:5] for q in products])))
        if not force and old and old["mark"] == mark and old.get("values") == VALUES and set(wanted) <= set(old.get("tried", old["fields"])) and all((target / f"f_{k}.webp").is_file() for k in old["fields"]) \
                and all((target / v / f"f_{k}.webp").is_file() for v, g in old.get("geo", {}).items() for k in g["fields"]):
            out[capture], kept = old, kept + 1
            continue
        if (most and made >= most) or (Path(folder) / ".lock").exists():
            left += 1
            if old:
                out[capture] = old
            continue
        out[capture] = {"mark": mark, "tried": wanted, "values": VALUES}
        for v, (images, items) in versions(folder, [p[:5] for p in products]).items():   # TODO 164: each georeferencing
            stats: dict = {}
            made_keys = make(folder, target / v if v else target, items, stats, images)
            found = variants(items)
            labels = {k: found[(FIELDS[k][2], FIELDS[k][3], FIELDS[k][4])] for k in made_keys if k in FIELDS and (FIELDS[k][2], FIELDS[k][3], FIELDS[k][4]) in found}
            entry = {"fields": made_keys, "stats": stats, **({"variants": labels} if labels else {})}
            if v:
                out[capture].setdefault("geo", {})[v] = entry
            else:
                out[capture].update(entry)
        made += 1
        _write(path, {**{k: v for k, v in known.items() if k not in out}, **out})
    db.close()
    _write(path, out)
    return made, kept, left


def _stats(entry: dict) -> dict:
    """A capture's statistics in stats.json: its fields', and under "geo" those of its other georeferencing versions (from
    this run's entries, else as read from stats.json)."""
    geo = {v: g["stats"] if "stats" in g else entry["stats"].get("geo", {}).get(v, {}) for v, g in entry.get("geo", {}).items()}
    return {**{k: x for k, x in entry["stats"].items() if k != "geo"}, **({"geo": geo} if geo else {})}


def _light(entry: dict) -> dict:
    """A capture's entry in renders.json: without the statistics (stats.json has them)."""
    out = {x: y for x, y in entry.items() if x != "stats"}
    if "geo" in out:
        out["geo"] = {v: {x: y for x, y in g.items() if x != "stats"} for v, g in out["geo"].items()}
    return out


def _write(path: Path, captures: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    stats = {"version": VALUES, "bins": BINS, "edges": {k: edges(k) for k, v in FIELDS.items() if v[10]},
             "captures": {k: _stats(v) for k, v in captures.items() if v.get("stats")}}
    for name, data in ((STATS, stats), (FILE, {"version": VERSION, "fields": legend(), "kinds": KINDS, "overview": OVERVIEW, "methods": SETTING.get("methods") or {}, "captures": {k: _light(v) for k, v in captures.items()}})):
        new = path.with_name(f".{name}.{os.getpid()}")
        new.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":") if name == STATS else None), encoding="utf-8")
        new.replace(path.with_name(name))


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--most", type=int, default=0, help="at most so many captures this time (0: all)")
    parser.add_argument("--capture", nargs="*", help="only these captures")
    parser.add_argument("--force", action="store_true", help="made again even when up to date")
    args = parser.parse_args(argv)
    made, kept, left = update(args.catalog.expanduser(), args.reports.expanduser(), args.most, set(args.capture or ()), args.force)
    print(f"pictures of products of {made} captures made, {kept} there, {left} left")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
