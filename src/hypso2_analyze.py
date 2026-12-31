#!/usr/bin/env python3
"""
Hypso-2 Capture Analysis & Figure Generator
------------------------------------------
Generates a comprehensive figure suite + interactive HTML report
from HYPSO2_HSI capture ZIP files.

Auto-discovers all atmospheric correction (AC) processors present in the capture
and runs independent analysis for each.

Usage:
    python hypso2_analyze.py path/to/capture.zip
"""

import argparse
import hashlib
import json
import os
import sys
import warnings
from pathlib import Path
from zipfile import ZipFile

warnings.filterwarnings("ignore", category=FutureWarning)

# ── Load .env credentials (Space-Track, etc.) ───────────────────────────────
_ENV_PATH = Path(__file__).resolve().parent.parent / ".env"
if _ENV_PATH.exists():
    with open(_ENV_PATH) as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            if key not in os.environ:
                os.environ[key] = val

# Centralized extraction cache
CACHE_DIR = Path.home() / ".cache" / "hypso2-analysis" / "extractions"

import numpy as np
import xarray as xr
import netCDF4 as nc

from hypso.io.naming import parse_product_name

# Shared helpers (configures matplotlib as a side-effect)
from reports.figures import savefig

# Analysis modules
from analysis.spectral import analyze_spectral
from analysis.comparison import analyze_comparison, analyze_comparison_ac
from analysis.bgc import analyze_bgc
from analysis.iop import analyze_iop
from analysis.masks import analyze_masks
from analysis.aod import analyze_aod
from analysis.indices import analyze_indices
from analysis.aux import analyze_aux
from analysis.tiles import generate_explorer_tiles

from reports.html_report import build_html
from reports.explorer import generate_explorer_page


def _place_product(src, dst):
    """The product next to the report: a hard link (no extra space, no symlink), or a copy on another disk."""
    import shutil
    if dst.is_symlink():
        dst.unlink()                # older versions linked symbolically
    if dst.exists():
        return
    try:
        os.link(src.resolve(), dst)
    except OSError:
        shutil.copy2(str(src), str(dst))


def _ensure_coastline_cache():
    """Download Natural Earth 110m land polygons if not cached."""
    import urllib.request, os
    coast_cache = Path.home() / ".cache" / "natural_earth_110m_land_simple.geojson"
    if coast_cache.exists():
        return coast_cache
    print("  Downloading Natural Earth coastlines...")
    os.makedirs(Path.home() / ".cache", exist_ok=True)
    url = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_land.geojson"
    tmp = str(Path.home() / ".cache" / "ne_110m_land_raw.geojson")
    urllib.request.urlretrieve(url, tmp)
    with open(tmp) as f:
        data = json.load(f)
    simple = {
        "type": "FeatureCollection",
        "features": [
            {"type": "Feature", "properties": {}, "geometry": f["geometry"]}
            for f in data["features"] if f.get("geometry")
        ]
    }
    with open(coast_cache, "w") as f:
        json.dump(simple, f)
    os.remove(tmp)
    print(f"  Cached: {coast_cache}")
    return coast_cache


def _write_footprint_files(footprint, outdir, granule_name):
    """Write footprint as GeoJSON, WKT, and shapefile using the granule name."""
    outdir = Path(outdir)
    
    if not footprint or len(footprint) < 3:
        return {}
    
    # Clean granule name for use as filename (remove path-unfriendly chars)
    safe_name = granule_name.replace(" ", "_").replace("/", "_")
    
    # GeoJSON
    geojson = {
        "type": "FeatureCollection",
        "features": [{
            "type": "Feature",
            "properties": {
                "name": granule_name,
                "source": "HYPSO-2"
            },
            "geometry": {
                "type": "Polygon",
                "coordinates": [footprint]
            }
        }]
    }
    gj_path = outdir / f"{safe_name}.geojson"
    with open(gj_path, "w") as fh:
        json.dump(geojson, fh, indent=2)
    print(f"  Footprint GeoJSON: {gj_path}")
    
    # WKT
    coords = ", ".join(f"{lon} {lat}" for lon, lat in footprint)
    wkt = f"POLYGON(({coords}))"
    wkt_path = outdir / f"{safe_name}.wkt"
    with open(wkt_path, "w") as fh:
        fh.write(wkt + "\n")
    print(f"  Footprint WKT: {wkt_path}")
    
    # World coastlines for self-hosted interactive map
    coast_cache = Path.home() / ".cache" / "natural_earth_110m_land_simple.geojson"
    if coast_cache.exists():
        import shutil
        coast_out = outdir / "world_coastlines.geojson"
        shutil.copy(str(coast_cache), str(coast_out))
        print(f"  Coastlines: {coast_out}")
    
    # Remove stale generic-named footprint files from earlier runs
    for stale in ("footprint.geojson", "footprint.wkt", "footprint.shp", "footprint.shx", "footprint.dbf"):
        (outdir / stale).unlink(missing_ok=True)
    
    # Shapefile (try pyshp, skip if unavailable)
    try:
        import shapefile
        sf_path = outdir / safe_name
        sf = shapefile.Writer(str(sf_path), shapeType=shapefile.POLYGON)
        sf.field("name", "C", 100)
        sf.record(granule_name)
        sf.poly([footprint])
        sf.close()
        print(f"  Footprint shapefile: {sf_path}")
        return {
            "geojson": str(gj_path.relative_to(outdir)),
            "wkt": str(wkt_path.relative_to(outdir)),
            "shp": str(sf_path.relative_to(outdir)) + ".shp",
        }
    except Exception as e:
        print(f"  Footprint shapefile skipped: {e}")
        return {
            "geojson": str(gj_path.relative_to(outdir)),
            "wkt": str(wkt_path.relative_to(outdir)),
        }


def _extract_product_metadata(products):
    """Extract NetCDF global attributes for each product file.

    Returns
    -------
    dict mapping page_key -> {attr_name: attr_value}
    """
    metadata = {}
    # L1A/B/C/D
    for level in ("L1A", "L1B", "L1C"):
        if products.get(level):
            page_key = level.lower()
            try:
                ds = nc.Dataset(str(products[level]["path"]))
                metadata[page_key] = {attr: getattr(ds, attr) for attr in ds.ncattrs()}
                ds.close()
            except Exception as e:
                print(f"  Metadata extraction failed for {level}: {e}")

    # L2A
    for qty, ac_dict in products.get("L2A", {}).items():
        for ac_name, info in ac_dict.items():
            ac_lower = ac_name.lower()
            if qty == "AUX":
                page_key = f"aux_{ac_lower}"
            else:
                page_key = f"l2a_{qty.lower()}_{ac_lower}"
            try:
                ds = nc.Dataset(str(info["path"]))
                metadata[page_key] = {attr: getattr(ds, attr) for attr in ds.ncattrs()}
                ds.close()
            except Exception as e:
                print(f"  Metadata extraction failed for {page_key}: {e}")

    # L2B
    for qty, ac_dict in products.get("L2B", {}).items():
        for ac_name, info in ac_dict.items():
            ac_lower = ac_name.lower()
            page_key = f"{qty.lower()}_{ac_lower}"
            try:
                ds = nc.Dataset(str(info["path"]))
                metadata[page_key] = {attr: getattr(ds, attr) for attr in ds.ncattrs()}
                ds.close()
            except Exception as e:
                print(f"  Metadata extraction failed for {page_key}: {e}")

    return metadata


def _extract_product_variables(products):
    """Extract NetCDF variable listings for each product file.

    Returns
    -------
    dict mapping page_key -> list of {name, shape, dtype, units, long_name}
    """
    variables = {}
    
    def _extract_vars(ds, page_key):
        var_list = []
        dims = set(ds.dimensions.keys())
        for vname in ds.variables:
            v = ds.variables[vname]
            # Skip dimension-only variables unless they have useful attrs
            if vname in dims and not v.ncattrs():
                continue
            shape = v.shape if v.shape != () else "scalar"
            dtype = str(v.dtype)
            units = getattr(v, "units", "—")
            long_name = getattr(v, "long_name", getattr(v, "description", "—"))
            var_list.append({
                "name": vname,
                "shape": shape,
                "dtype": dtype,
                "units": units,
                "long_name": long_name,
            })
        variables[page_key] = var_list
    
    # L1A/B/C/D
    for level in ("L1A", "L1B", "L1C"):
        if products.get(level):
            page_key = level.lower()
            try:
                ds = nc.Dataset(str(products[level]["path"]))
                _extract_vars(ds, page_key)
                ds.close()
            except Exception as e:
                print(f"  Variable extraction failed for {level}: {e}")
                variables[page_key] = []
    
    # L2A
    for qty, ac_dict in products.get("L2A", {}).items():
        for ac_name, info in ac_dict.items():
            ac_lower = ac_name.lower()
            if qty == "AUX":
                page_key = f"aux_{ac_lower}"
            else:
                page_key = f"l2a_{qty.lower()}_{ac_lower}"
            try:
                ds = nc.Dataset(str(info["path"]))
                _extract_vars(ds, page_key)
                ds.close()
            except Exception as e:
                print(f"  Variable extraction failed for {page_key}: {e}")
                variables[page_key] = []
    
    # L2B
    for qty, ac_dict in products.get("L2B", {}).items():
        for ac_name, info in ac_dict.items():
            ac_lower = ac_name.lower()
            page_key = f"{qty.lower()}_{ac_lower}"
            try:
                ds = nc.Dataset(str(info["path"]))
                _extract_vars(ds, page_key)
                ds.close()
            except Exception as e:
                print(f"  Variable extraction failed for {page_key}: {e}")
                variables[page_key] = []
    
    return variables


def _extract_product_qc_flags(products):
    """Extract quality-control flag statistics from each product NetCDF.

    Returns
    -------
    dict mapping page_key -> {"pixel_flags": [...], "ocsmart_l2_flags": [...],
                              "shape": (lines, samples)}
    Each flag entry is {"name": str, "counts": [(value, count, pct), ...],
                        "flag_masks": [...], "flag_meanings": [...],
                        "total_pixels": int}
    """
    import numpy as np
    qc_flags = {}

    def _extract_flags(ds, page_key):
        result = {"shape": None, "pixel_flags": None, "ocsmart_l2_flags": None}
        # Store spatial dimensions if available
        for dim in ("lines", "samples", "y", "x", "latitude", "longitude"):
            if dim in ds.dimensions:
                result["shape"] = (ds.dimensions["lines"].size, ds.dimensions["samples"].size)
                break
        if result["shape"] is None:
            result["shape"] = (0, 0)

        for vname in ds.variables:
            v = ds.variables[vname]
            # pixel_flags (uint8 bit-mask)
            if vname == "pixel_flags":
                data = v[:]
                flag_masks = getattr(v, "flag_masks", None)
                flag_meanings = getattr(v, "flag_meanings", "")
                meanings = flag_meanings.split() if flag_meanings else []
                total = data.size
                counts = []
                if flag_masks is not None:
                    for mask, meaning in zip(flag_masks, meanings):
                        count = int(np.sum((data & mask) != 0))
                        counts.append((meaning, mask, count, 100.0 * count / total))
                else:
                    unique, counts_arr = np.unique(data, return_counts=True)
                    for val, cnt in zip(unique, counts_arr):
                        counts.append((f"value_{val}", val, int(cnt), 100.0 * int(cnt) / total))
                result["pixel_flags"] = {
                    "total_pixels": total,
                    "counts": counts,
                    "flag_masks": flag_masks.tolist() if flag_masks is not None else [],
                    "flag_meanings": meanings,
                    "dtype": str(v.dtype),
                }
            # ocsmart_l2_flags (int16 categorical)
            elif vname == "ocsmart_l2_flags":
                data = v[:]
                total = data.size
                unique, counts_arr = np.unique(data, return_counts=True)
                counts = []
                for val, cnt in zip(unique, counts_arr):
                    counts.append((int(val), int(cnt), 100.0 * int(cnt) / total))
                result["ocsmart_l2_flags"] = {
                    "total_pixels": total,
                    "counts": counts,
                    "dtype": str(v.dtype),
                }
        qc_flags[page_key] = result

    # L1A/B/C/D
    for level in ("L1A", "L1B", "L1C"):
        if products.get(level):
            page_key = level.lower()
            try:
                ds = nc.Dataset(str(products[level]["path"]))
                _extract_flags(ds, page_key)
                ds.close()
            except Exception as e:
                print(f"  QC extraction failed for {level}: {e}")
                qc_flags[page_key] = {"shape": (0, 0), "pixel_flags": None, "ocsmart_l2_flags": None}

    # L2A
    for qty, ac_dict in products.get("L2A", {}).items():
        for ac_name, info in ac_dict.items():
            ac_lower = ac_name.lower()
            if qty == "AUX":
                page_key = f"aux_{ac_lower}"
            else:
                page_key = f"l2a_{qty.lower()}_{ac_lower}"
            try:
                ds = nc.Dataset(str(info["path"]))
                _extract_flags(ds, page_key)
                ds.close()
            except Exception as e:
                print(f"  QC extraction failed for {page_key}: {e}")
                qc_flags[page_key] = {"shape": (0, 0), "pixel_flags": None, "ocsmart_l2_flags": None}

    # L2B
    for qty, ac_dict in products.get("L2B", {}).items():
        for ac_name, info in ac_dict.items():
            ac_lower = ac_name.lower()
            page_key = f"{qty.lower()}_{ac_lower}"
            try:
                ds = nc.Dataset(str(info["path"]))
                _extract_flags(ds, page_key)
                ds.close()
            except Exception as e:
                print(f"  QC extraction failed for {page_key}: {e}")
                qc_flags[page_key] = {"shape": (0, 0), "pixel_flags": None, "ocsmart_l2_flags": None}

    return qc_flags


def _generate_static_map(footprint, outdir, granule_name):
    """Generate a self-contained static map PNG of the capture footprint."""
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from matplotlib.patches import Polygon
    import matplotlib.patheffects as pe
    
    outdir = Path(outdir)
    lons = [p[0] for p in footprint]
    lats = [p[1] for p in footprint]
    
    # Compute bounds with padding
    lon_min, lon_max = min(lons), max(lons)
    lat_min, lat_max = min(lats), max(lats)
    lon_pad = max((lon_max - lon_min) * 0.3, 0.5)
    lat_pad = max((lat_max - lat_min) * 0.3, 0.5)
    
    fig, ax = plt.subplots(figsize=(10, 8), dpi=150)
    
    # Ocean background
    ax.set_facecolor('#0f1729')
    fig.patch.set_facecolor('#0f1729')
    
    # Draw footprint
    poly = Polygon(list(zip(lons, lats)), closed=True, 
                   facecolor='none', edgecolor='#4fc3f7', linewidth=2.5,
                   path_effects=[pe.withStroke(linewidth=4, foreground='#000000')])
    ax.add_patch(poly)
    # Fill with semi-transparent color
    fill_poly = Polygon(list(zip(lons, lats)), closed=True,
                        facecolor='#4fc3f7', alpha=0.15, edgecolor='none')
    ax.add_patch(fill_poly)
    
    # Center marker
    center_lon = (lon_min + lon_max) / 2
    center_lat = (lat_min + lat_max) / 2
    ax.plot(center_lon, center_lat, marker='*', markersize=16, color='#ff6b6b',
            markeredgecolor='#000', markeredgewidth=1, zorder=10)
    ax.text(center_lon + lon_pad * 0.05, center_lat + lat_pad * 0.05, 
            granule_name, color='#fff', fontsize=9, fontweight='bold',
            path_effects=[pe.withStroke(linewidth=2, foreground='#000')])
    
    # Grid lines
    ax.grid(True, color='#334155', linewidth=0.5, alpha=0.7)
    ax.set_xlim(lon_min - lon_pad, lon_max + lon_pad)
    ax.set_ylim(lat_min - lat_pad, lat_max + lat_pad)
    ax.set_aspect('equal', adjustable='box')
    ax.set_xlabel('Longitude (°E)', color='#94a3b8', fontsize=9)
    ax.set_ylabel('Latitude (°N)', color='#94a3b8', fontsize=9)
    ax.tick_params(colors='#94a3b8', labelsize=8)
    for spine in ax.spines.values():
        spine.set_color('#334155')
    
    # Title
    ax.set_title('🛰️  Capture Footprint', color='#e2e8f0', fontsize=11, fontweight='bold', pad=10)
    
    # Lat/lon annotations on edges
    ax.text(0.02, 0.02, f'{center_lat:.2f}°N, {center_lon:.2f}°E', 
            transform=ax.transAxes, color='#94a3b8', fontsize=8, 
            bbox=dict(boxstyle='round,pad=0.3', facecolor='#1e293b', edgecolor='#334155'))
    
    plt.tight_layout()
    map_path = outdir / "static_map.png"
    fig.savefig(map_path, dpi=150, bbox_inches='tight', facecolor='#0f1729', edgecolor='none')
    plt.close(fig)
    print(f"  Static map: {map_path}")
    return str(map_path.relative_to(outdir))


def _extract_footprint(lat, lon):
    """Extract capture footprint as a clockwise boundary polygon [(lon, lat), ...]."""
    h, w = lat.shape
    pts = []
    # Top edge (left → right)
    for i in range(0, w, max(1, w // 50)):
        pts.append([float(lon[0, i]), float(lat[0, i])])
    # Right edge (top → bottom)
    for j in range(0, h, max(1, h // 20)):
        pts.append([float(lon[j, -1]), float(lat[j, -1])])
    # Bottom edge (right → left)
    for i in range(w - 1, -1, -max(1, w // 50)):
        pts.append([float(lon[-1, i]), float(lat[-1, i])])
    # Left edge (bottom → top)
    for j in range(h - 1, -1, -max(1, h // 20)):
        pts.append([float(lon[j, 0]), float(lat[j, 0])])
    # Close polygon
    if pts:
        pts.append(pts[0])
    return pts


# ---------------------------------------------------------------------------
# Data engine
# ---------------------------------------------------------------------------

class CaptureData:
    """Load HYPSO-2 capture data from a ZIP file or an already-extracted directory."""

    def __init__(self, path: Path, clean: bool = False):
        self.folder = self._resolve(Path(path), clean=clean)
        with open(self._find("*-meta.json")) as fh:
            self.meta = json.load(fh)

    def _resolve(self, path: Path, clean: bool = False) -> Path:
        """Use directory directly if given a folder, otherwise extract ZIP."""
        import shutil, tempfile

        if path.is_dir():
            print(f"  Using capture directory: {path}")
            return path

        # It's a ZIP — use centralized cache
        CACHE_DIR.mkdir(parents=True, exist_ok=True)

        file_hash = hashlib.sha256(path.read_bytes()).hexdigest()[:8]
        cache_name = f"{path.stem}-{file_hash}"
        cache_path = CACHE_DIR / cache_name
        hash_file = cache_path / ".extraction_hash"

        if clean:
            if cache_path.exists():
                print(f"  Re-extracting {path.name} (--clean)")
                shutil.rmtree(cache_path)
            else:
                print(f"  Extracting {path.name}")
        elif cache_path.exists():
            if hash_file.exists() and hash_file.read_text().strip() == file_hash:
                print(f"  Using cached extraction: {cache_path}")
                return cache_path
            else:
                print(f"  Cache stale — re-extracting {path.name}")
                shutil.rmtree(cache_path)
        else:
            print(f"  Extracting {path.name}")

        with tempfile.TemporaryDirectory(dir=CACHE_DIR) as tmpdir:
            tmp_path = Path(tmpdir)
            with ZipFile(path, "r") as zf:
                zf.extractall(path=tmp_path)

            entries = [e for e in tmp_path.iterdir() if e.name != ".extraction_hash"]
            if len(entries) == 1 and entries[0].is_dir():
                src = entries[0]
            else:
                src = tmp_path

            if src != tmp_path:
                shutil.move(str(src), str(cache_path))
            else:
                cache_path.mkdir(exist_ok=True)
                for item in src.iterdir():
                    shutil.move(str(item), str(cache_path / item.name))

        (cache_path / ".extraction_hash").write_text(file_hash)
        return cache_path

    def _find(self, pat: str) -> Path:
        m = sorted(p for p in self.folder.rglob(pat) if "work" not in p.relative_to(self.folder).parts)
        if not m and pat == "*.L1C.nc":          # only another release's L1C (e.g. OC-SMART alone)
            m = sorted(self.folder.rglob("*.L1C.*.nc"))
        if not m:
            raise FileNotFoundError(f"No file matching '{pat}'")
        return m[0]

    def load_spectral(self, glob: str, prefix: str):
        ds = xr.open_dataset(self._find(glob), decode_times=False)
        names = sorted(
            [v for v in ds.variables if v.startswith(f"{prefix}_")],
            key=lambda n: float(
                getattr(
                    ds[n],
                    "wavelength",
                    getattr(ds[n], "radiation_wavelength", 0.0),
                )
            ),
        )
        wls = np.array(
            [
                float(
                    getattr(
                        ds[v],
                        "wavelength",
                        getattr(ds[v], "radiation_wavelength", 0.0),
                    )
                )
                for v in names
            ]
        )
        lat = np.array(ds["latitude"])
        lon = np.array(ds["longitude"])
        cube = (
            np.stack([np.array(ds[v]) for v in names], axis=-1)
            .astype(np.float32)
        )
        return cube, wls, lat, lon, ds, names

    def load_bgc(self, path_glob: str):
        ds = xr.open_dataset(self._find(path_glob), decode_times=False)
        skip = {
            "sensor_zenith", "sensor_azimuth", "solar_zenith",
            "solar_azimuth", "relative_azimuth", "pixel_flags",
            "ocsmart_l2_flags", "crs_wgs84", "latitude", "longitude",
        }
        names = [v for v in ds.variables if v not in skip and ds[v].ndim == 2]
        lat = np.array(ds["latitude"])
        lon = np.array(ds["longitude"])
        return ds, names, lat, lon

    def discover_products(self):
        """Scan capture folder and return structured product catalogue.

        Returns
        -------
        dict with keys: L1A, L1B, L1C, L2A, L2B
        L2A/L2B are nested {quantity: {ac_name: {"path": Path, "prefix": str}}}
        """
        products = {"L1A": None, "L1B": None, "L1C": None, "L2A": {}, "L2B": {}}
        for nc in sorted(self.folder.rglob("*.nc")):
            try:
                info = parse_product_name(nc.name)
            except Exception:
                continue
            level = info.level
            ac = info.ac
            qty = info.quantity
            # AC tools' working files (a staged "...-l1c.nc") are not products; nor are files
            # with the old names and levels, except the ground segment's L1A.
            if "work" in nc.relative_to(self.folder).parts or (info.style == "legacy" and level != "L1A"):
                continue
            if level in ("L1A", "L1B", "L1C") and qty is None:
                # the unlabelled file (main calibration release) before OC-SMART's .L1C.v31v2spec.nc
                if products[level] is None or (info.label is None and info.style == "current"):
                    products[level] = {"path": nc, "prefix": None}
            elif level in ("L2A", "L2B") and ac and qty:
                bucket = products[level]
                if qty not in bucket:
                    bucket[qty] = {}
                # Determine spectral prefix from quantity
                prefix_map = {"RRS": "Rrs", "RHOS": "rhos", "AUX": None}
                prefix = prefix_map.get(qty, qty.lower())
                bucket[qty][ac] = {"path": nc, "prefix": prefix}
        return products


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main():
    parser = argparse.ArgumentParser(description="Analyze HYPSO-2 capture.")
    parser.add_argument("input", help="Path to HYPSO-2 capture ZIP or extracted directory")
    parser.add_argument("-o", "--outdir", default=None, help="Output directory")
    parser.add_argument("--clean", action="store_true", help="Force re-extraction (ZIP only), ignore cache")
    parser.add_argument("--page", action="store_true",
                        help="Write page.json and its figures for the website, instead of the report's own HTML pages")
    parser.add_argument("--explorer", action="store_true", help="Generate interactive Data Explorer tiles and page (slow)")
    args = parser.parse_args()

    capture_path = Path(args.input)
    if not capture_path.exists():
        print(f"ERROR: input not found: {capture_path}")
        sys.exit(1)

    outdir = (
        Path(args.outdir)
        if args.outdir
        else capture_path.parent / f"{capture_path.stem}_analysis"
    )
    outdir.mkdir(parents=True, exist_ok=True)
    print(f"Output directory: {outdir}")

    # Create subdirectories
    from config import OUTPUT_SUBDIRS
    subdirs = {}
    for key, subdir_name in OUTPUT_SUBDIRS.items():
        subdirs[key] = outdir / subdir_name
        subdirs[key].mkdir(exist_ok=True)

    capture = CaptureData(capture_path, clean=args.clean)
    print(
        f"Capture: {capture.meta.get('target_latitude')}°N, "
        f"{capture.meta.get('target_longitude')}°E"
    )

    # Copy static assets (MapLibre) to output so pages work offline
    static_src = Path(__file__).parent / "reports" / "static"
    if static_src.exists():
        static_dst = outdir / "static"
        static_dst.mkdir(exist_ok=True)
        for f in ("maplibre-gl.js", "maplibre-gl.css"):
            src = static_src / f
            if src.exists():
                import shutil
                shutil.copy(str(src), str(static_dst / f))
                print(f"  Static asset: {static_dst / f}")

    # Discover all products / AC processors
    products = capture.discover_products()
    print(f"\n{'='*50}\n  Discovered Products\n{'='*50}")
    for lvl in ("L1C", "L2A", "L2B"):
        if lvl == "L1C" and products["L1C"]:
            print(f"  L1C: {products['L1C']['path'].name}")
        elif products[lvl]:
            for qty, acs in products[lvl].items():
                print(f"  {lvl} {qty}: {', '.join(sorted(acs.keys()))}")

    # Extract footprint polygon from L1C
    footprint = None
    map_image = None
    try:
        cube, wls, lat, lon, ds, var_names = capture.load_spectral("*.L1C.nc", "rhot")
        footprint = _extract_footprint(lat, lon)
        ds.close()
        del cube
        print(f"\n  Footprint: {len(footprint)} boundary points extracted")
        _ensure_coastline_cache()
        _write_footprint_files(footprint, outdir, capture_path.stem)
        map_image = _generate_static_map(footprint, outdir, capture_path.stem)
    except Exception as e:
        print(f"\n  Footprint extraction skipped: {e}")

    stats = {}
    ac_registry = {}   # tracks what ACs were analyzed for HTML generation

    # ── L1C analysis ─────────────────────────────────────────────────────────
    if products["L1C"]:
        stats["L1C"] = analyze_spectral(
            capture, "*.L1C.nc", "rhot", "rhot",
            subdirs["spectral"], "L1C (Top-of-Atmosphere)"
        )

    # ── L2A analyses per AC × quantity ──────────────────────────────────────
    for qty, ac_dict in products.get("L2A", {}).items():
        for ac_name, info in ac_dict.items():
            prefix = info["prefix"]
            
            if qty == "AUX":
                # AUX products: geometry, flags, transmittance maps
                aux_ac_dir = subdirs.get("aux_products", subdirs["indices"]) / ac_name
                aux_ac_dir.mkdir(exist_ok=True)
                try:
                    analyze_aux(capture, aux_ac_dir, ac_name)
                    ac_registry.setdefault("L2A", {}).setdefault("AUX", {})[ac_name] = {
                        "stats_key": None,
                        "prefix": None,
                    }
                except FileNotFoundError as e:
                    print(f"  AUX skipped: {e}")
                continue
            
            if prefix is None:
                continue
            
            glob = f"*.L2A.{qty}.{ac_name}.nc"
            ylabel = f"{qty} ({'sr⁻¹' if qty == 'RRS' else ''})"
            label = f"L2A {qty} — {ac_name.upper()}"
            key = f"L2A_{qty}_{ac_name}"
            # two methods with the same quantity (RHOS of DPS and MACHI) must not overwrite each other
            spectral_dir = subdirs["spectral"] / ac_name if args.page else subdirs["spectral"]
            spectral_dir.mkdir(exist_ok=True)
            print(f"\n{'='*50}\n  Analyzing {label}\n{'='*50}")
            try:
                stats[key] = analyze_spectral(
                    capture, glob, prefix, ylabel, spectral_dir, label
                )
                ac_registry.setdefault("L2A", {}).setdefault(qty, {})[ac_name] = {
                    "stats_key": key,
                    "prefix": prefix,
                }
            except FileNotFoundError as e:
                print(f"  Skipped: {e}")
            
            # Indices & AOD from L2A RRS are AC-dependent
            if qty == "RRS":
                indices_ac_dir = subdirs["indices"] / ac_name
                indices_ac_dir.mkdir(exist_ok=True)
                try:
                    analyze_aod(capture, indices_ac_dir, ac_name)
                except FileNotFoundError as e:
                    print(f"  AOD skipped: {e}")
                try:
                    analyze_indices(capture, indices_ac_dir, ac_name)
                except FileNotFoundError as e:
                    print(f"  Indices skipped: {e}")

    # ── L2B analyses per AC × quantity ──────────────────────────────────────
    bgc_stats = {}
    iop_info = {}
    for qty, ac_dict in products.get("L2B", {}).items():
        for ac_name, info in ac_dict.items():
            glob = f"*.L2B.{qty}.{ac_name}.nc"
            if qty == "BGC":
                print(f"\n{'='*50}\n  Analyzing L2B BGC — {ac_name.upper()}\n{'='*50}")
                try:
                    bgc_ac_dir = subdirs["bgc"] / ac_name          # one folder per AC, as IOP: files of the same name
                    bgc_ac_dir.mkdir(exist_ok=True)
                    bgc_stats[ac_name] = analyze_bgc(capture, bgc_ac_dir, ac_name)
                    ac_registry.setdefault("L2B", {}).setdefault("BGC", {})[ac_name] = {
                        "stats_key": f"BGC_{ac_name}",
                        "prefix": None,
                    }
                except FileNotFoundError as e:
                    print(f"  Skipped: {e}")
            elif qty == "LANDVI":
                # land vegetation indices (hypso-package, from a land correction's RHOS: SREM): maps as BGC's
                try:
                    landvi_ac_dir = subdirs["landvi"] / ac_name
                    landvi_ac_dir.mkdir(exist_ok=True)
                    analyze_bgc(capture, landvi_ac_dir, ac_name, group="LANDVI")
                    ac_registry.setdefault("L2B", {}).setdefault("LANDVI", {})[ac_name] = {"stats_key": None, "prefix": None}
                except FileNotFoundError as e:
                    print(f"  Skipped: {e}")
            elif qty == "IOP":
                print(f"\n{'='*50}\n  Analyzing L2B IOP — {ac_name.upper()}\n{'='*50}")
                try:
                    # IOP gets its own subfolder per AC so files don't collide
                    iop_ac_dir = subdirs["iop"] / ac_name
                    iop_ac_dir.mkdir(exist_ok=True)
                    iop_info[ac_name] = analyze_iop(capture, iop_ac_dir)
                    ac_registry.setdefault("L2B", {}).setdefault("IOP", {})[ac_name] = {
                        "stats_key": f"IOP_{ac_name}",
                        "prefix": None,
                    }
                except FileNotFoundError as e:
                    print(f"  Skipped: {e}")

    # ── Cross-AC comparison (if multiple ACs for same quantity) ──────────────
    ac_comparison = {}
    for lvl in ("L2A", "L2B"):
        if lvl not in ac_registry:
            continue
        for qty, acs in ac_registry[lvl].items():
            ac_names = list(acs.keys())
            comp_dir = subdirs["comparison"] / f"{lvl}_{qty.lower()}"
            # Clean stale files regardless of whether we re-run
            if comp_dir.exists():
                for f in comp_dir.glob("*.png"):
                    f.unlink()
            if len(ac_names) > 1:
                print(f"\n{'='*50}\n  AC Comparison: {lvl} {qty}\n{'='*50}")
                comp_dir.mkdir(exist_ok=True)
                try:
                    analyze_comparison_ac(capture, comp_dir, lvl, qty, ac_names)
                    ac_comparison.setdefault(lvl, {})[qty] = comp_dir
                except Exception as e:
                    print(f"  Comparison failed: {e}")

    # ── Other analyses (quantity-agnostic) ──────────────────────────────────
    print(f"\n{'='*50}\n  Atmospheric Correction Comparison\n{'='*50}")
    # Per-AC L1C vs L2A comparison (not just first RRS AC)
    if "L1C" in stats and "L2A" in ac_registry:
        for qty, ac_dict in ac_registry["L2A"].items():
            if qty == "AUX":
                continue
            for ac_name in ac_dict.keys():
                try:
                    analyze_comparison(capture, subdirs["comparison"], ac_name, qty)
                except Exception as e:
                    print(f"  Comparison skipped for {ac_name} {qty}: {e}")

    mask_summary = analyze_masks(capture, subdirs["masks"])

    # ── Data Explorer (optional, slow) ──────────────────────────────────────
    if args.explorer:
        print(f"\n{'='*50}\n  Generating Data Explorer\n{'='*50}")
        explorer_dir = outdir / "explorer"
        explorer_dir.mkdir(exist_ok=True)
        generate_explorer_tiles(capture, explorer_dir, products)
        generate_explorer_page(outdir)

    # Derive granule name from ZIP filename
    granule_name = capture_path.stem

    # Prepare data/ directory with symlinks to source NetCDFs for downloads page
    if not args.page:
        data_dir = outdir / "data"
        data_dir.mkdir(exist_ok=True)
        sources = [products[lvl]["path"] for lvl in ("L1A", "L1B", "L1C") if products.get(lvl)]
        sources += [prod["path"] for lvl in ("L2A", "L2B") for acs in products.get(lvl, {}).values() for prod in acs.values()]
        for src in sources:
            _place_product(src, data_dir / src.name)

    # Extract per-product NetCDF metadata for HTML rendering
    print(f"\n{'='*50}\n  Extracting Product Metadata\n{'='*50}")
    product_metadata = _extract_product_metadata(products)

    print(f"\n{'='*50}\n  Extracting Product Variables\n{'='*50}")
    product_variables = _extract_product_variables(products)

    print(f"\n{'='*50}\n  Extracting QC Flags\n{'='*50}")
    qc_flags = _extract_product_qc_flags(products)

    # Fetch TLE from space-track.org
    print(f"\n{'='*50}\n  Fetching TLE Data\n{'='*50}")
    tle_info = None
    # catalog_id is in L1C NetCDF global attrs, not meta.json
    l1c_meta = product_metadata.get("l1c", {})
    catalog_id = l1c_meta.get("catalog_id")
    ts_acquired = capture.meta.get("timestamp_acquired")
    if args.page:
        pass                        # no network; a TLE may be years from the capture
    elif catalog_id and ts_acquired:
        from tle_fetcher import fetch_tle
        tle_info = fetch_tle(catalog_id, ts_acquired, cache_dir=outdir / "tle")
        if tle_info:
            tle_path = outdir / f"{granule_name}.tle"
            tle_path.write_text(tle_info["tle"])
            print(f"  TLE saved: {tle_path}")
    else:
        print(f"  [TLE] No catalog_id ({catalog_id}) or timestamp ({ts_acquired}) available")

    if args.page:
        from reports.manifest import write_page
        path = write_page(outdir, capture.meta, granule_name, products, product_metadata, product_variables, qc_flags,
                          mask_summary, ac_registry, tle_info)
        for chart in outdir.rglob("*_chart*.html"):     # their lines are in page.json
            chart.unlink()
        print(f"  Page: {path}")
        return

    build_html(
        outdir,
        capture.meta,
        stats,
        bgc_stats,
        iop_info,
        mask_summary,
        granule_name=granule_name,
        footprint=footprint,
        map_image=map_image,
        ac_registry=ac_registry,
        ac_comparison=ac_comparison,
        explorer=args.explorer,
        products=products,
        product_metadata=product_metadata,
        product_variables=product_variables,
        qc_flags=qc_flags,
        tle_info=tle_info,
    )
    print(f"\n{'='*50}\n  All figures written to {outdir}\n{'='*50}")


if __name__ == "__main__":
    main()
