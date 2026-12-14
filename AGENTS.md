# Agent Guide: hypso-portal

**UI work:** read `DESIGN.md` first. One look and behaviour per kind of element across the whole site; copy the existing element, never invent a variant.

## Overview

Web portal for browsing and visualising HYPO hyperspectral imagery captures. Generates interactive HTML reports from processed HYPSO-1/2 satellite capture ZIP files, with modular analysis and report generation.

**Critical dependency:** `hypso-package` lives at `/home/cameron/Projects/hypso-package/` and should be used for all HYPSO-specific operations (reading products, geometry, masks, RGB generation, provenance). Do **not** reinvent these.

---

## hypso-package Capabilities

### Installation
```bash
cd /home/cameron/Projects/hypso-package/hypso
pip install -e . -q
```

### Core Modules

#### `hypso.io.product`
**USE THIS for reading any HYPSO NetCDF file.**

```python
from hypso.io.product import read_product, parse_product_name
from pathlib import Path

# Returns xarray DataTree with proper HYPSO structure
prod = read_product("path/to/HYPSO2_HSI.*.L2A.RRS.ocsmart.nc")

# Product naming parser
name_info = parse_product_name("HYPSO2_HSI.20261009T023054.koreanCalValES27.L2A.RRS.ocsmart.nc")
# → ProductName(sat_id='HYPSO-2', time=..., target='koreanCalValES27', 
#                level='L2A', ac='ocsmart', quantity='RRS', ...)
```

**Product structure (DataTree):**
```
/                         root Dataset with attrs (processing_level, target_latitude, etc.)
    <prefix>              product cube: "dn" (L1A), "rhot" (L1C), "Rrs"/"rhos" (L2A)
    wavelength            coord (bands)
    radiation_wavelength  coord (bands) — precise calibrated
    fwhm                  coord (bands)
    latitude, longitude   2D arrays
    pixel_flags           optional CF flag variable
    <derived products>    e.g. chlor_a_oci, tsm_yoc, aod_*
/metadata/<group>         child nodes per metadata group
/metadata/processing/<step>  provenance steps!
```

#### `hypso.io.provenance`
**USE THIS for processing lineage / provenance tracking.**

```python
from hypso.io.provenance import add_step, software_attrs, calibration_attrs, utc_now

# Add a processing step to a product
add_step(product_dt, step_name="l2a", input_file="l1c.nc", 
         parameters={"aerosol_model": "maritime"})

# Key functions:
# - utc_now() → ISO 8601 UTC timestamp
# - software_attrs() → hypso-package version, git commit
# - calibration_attrs(package, files) → calibration file SHA256s
# - redact(settings) → removes credential-like keys
```

**Provenance is stored in `/metadata/processing/<step>` nodes with attrs:**
- `date_utc`
- `software`, `software_version`, `software_git_commit`
- `input_file`
- `parameters` (JSON for non-scalars)
- `ac.tool`, `ac.version`, `ac.settings_effective` (for AC steps)

#### `hypso.geometry.geometry`
**USE THIS for all coordinate / ECEF / satellite geometry calculations.**

```python
from hypso.geometry import geometry as geo

# Constants
geo.R_eq        # WGS84 equatorial radius = 6378137.0 m
geo.R_pl        # Polar radius ≈ 6356752.0 m
geo.f           # Flattening
geo.e_2         # Eccentricity squared

# Key functions:
# - compute_local_angles(lat, lon, sat_pos_ecef, sun_pos_ecef) 
#     → zenith/azimuth angles for satellite and sun
# - ecef_to_lat_lon_alt(x, y, z) → convert ECEF to geodetic
# - direct_georeference(...) → georeference a capture from ADCS data
# - interpolate_at_frame_nc(adcs, lines_timestamps, ...) 
#     → interpolate satellite position/orientation at frame times
# - pixel_index_to_angle(...) → convert pixel column to angle
# - ellipsoid_line_intersection(...) → ray-ellipsoid intersection
```

**For 3D visualization:** Use `geo.R_eq` and the ECEF conversion functions instead of approximating with a sphere.

#### `hypso.geometry.bbox`
**USE THIS for footprint/bounding box computation.**

```python
from hypso.geometry import bbox
# TBD: read the module for specific functions
```

#### `hypso.masks.sea_land_cloud`
**USE THIS for water/land/cloud masks when available.**

```python
from hypso.masks.sea_land_cloud import sea_land_cloud_masks, read_sea_land_cloud

masks = sea_land_cloud_masks("sea-land-cloud.labels", shape=(lines, samples))
# → {"water": bool_array, "land": bool_array, "cloud": bool_array}
```

**Also see `hypso.masks.flags`** for pixel flag interpretation.

#### `hypso.rgb` — RGB Generation
**USE THIS instead of manual band stacking.**

Modules:
- `hypso.rgb.hsi2rgb` — convert hyperspectral cube to RGB
- `hypso.rgb.product` — RGB from product
- `hypso.rgb.maps` — map RGB generation
- `hypso.rgb.camera` — camera simulation

#### `hypso.sensors.hypso2`
**USE THIS for sensor configuration (band names, wavelengths, FWHM).**

```python
from hypso.sensors import hypso2
# TBD: read for specific API
```

#### `hypso.grid`
**USE THIS for regridding / resampling products to map projections.**

- `hypso.grid.resample` — resample to target grid
- `hypso.grid.regridding` — regrid operations
- `hypso.grid.areas` — area definitions

#### `hypso.processing`
Processing pipeline modules:
- `hypso.processing.capture` — capture metadata, sensor profiles
- `hypso.processing.calibrate` — L1A → L1C calibration
- `hypso.processing.toa` — top-of-atmosphere
- `hypso.processing.atmospheric` — atmospheric correction wrappers
- `hypso.processing.l2b` — L2B bio-optical products
- `hypso.processing.l2b_algorithms` — specific algorithms (Chl-a, TSM, etc.)

#### `hypso.io.naming`
**USE THIS for product filename parsing/generation.**

```python
from hypso.io.naming import parse_product_name, product_name

info = parse_product_name(filename)  # → ProductName dataclass
new_name = product_name(sat_id="HYPSO-2", time=dt, target="site", level="L2A")
```

#### `hypso.io.cf`
CF conventions compatibility helpers.

---

## Our Project Architecture

### Entry Point
`src/hypso2_analyze.py` — CLI wrapper. Calls analysis modules and builds HTML report.

### Analysis Modules (in `src/analysis/`)
| Module | Purpose | Should Use hypso-package? |
|--------|---------|---------------------------|
| `spectral.py` | RGB, spectra, samples | ✅ Use `hypso.rgb`, `hypso.io.product` |
| `comparison.py` | L1C vs L2A comparison | ✅ Use `hypso.io.product` |
| `bgc.py` | Bio-geo-chemical maps | ✅ Use `hypso.processing.l2b` |
| `iop.py` | Inherent optical properties | ✅ Use `hypso.io.product` |
| `masks.py` | Mask analysis | ✅ Use `hypso.masks` |
| `aod.py` | Aerosol optical depth | ✅ Use `hypso.io.product` |
| `indices.py` | NDCI, FAI | ✅ Use `hypso.io.product` |
| `geometry.py` | 3D viz | ✅ Use `hypso.geometry.geometry` |
| `ac_comparison.py` | AC comparison *planned* | ✅ Discover ACs via `hypso.ac` |

### Report Modules (in `src/reports/`)
| Module | Purpose |
|--------|---------|
| `html_report.py` | Multi-page HTML report builder |
| `figures.py` | Matplotlib helpers (savefig, plot_map, scalebar) |
| `interactive.py` | Plotly.js inline chart generators |

### Configuration
`src/config.py` — centralized config (DPI, colormaps, ranges, RGB combos, index config).

---

## Key Design Decisions

1. **Output structure:** Files organized into subdirectories:
   ```
   output/
   ├── spectral_analysis/
   ├── bgc_products/
   ├── iop_products/
   ├── comparison/
   ├── masks/
   ├── indices/
   └── reports/  (HTML pages)
   ```

2. **Multi-page HTML report** (`index.html` + per-product pages)
   - `index.html` — overview, metadata table, map, mask summary, spectral stats
   - `l1c.html`, `l2a_rrs.html`, `l2a_rhos.html` — individual product pages
   - `comparison.html`, `masks.html`, `indices.html`, `bgc.html`, `iop.html`
   - `ac_comparison.html` *planned* — side-by-side AC comparison
   - `provenance.html` *planned* — full processing lineage
   - `geometry.html` *planned* — 3D viewing geometry

3. **Figures:**
   - Spatial plots: individual PNGs (no more multi-panel), 300 DPI, with scalebar + lat/lon labels
   - Spectra/scatter: inline interactive Plotly.js charts in HTML pages (zoom, hover, export)
   - Maps: MapLibre GL JS (reliable tiles, no API key, 2D/3D globe toggle)

4. **Interactivity:**
   - Keyboard lightbox (← → arrows, ESC)
   - Touch swipe in lightbox
   - Theme toggle (light/dark, localStorage persistence)
   - Map pan/zoom + footprint polygon + external links (Google Maps, OSM)

---

## Refactor Checklist (use hypso-package)

- [ ] Replace raw `xr.open_dataset()` with `hypso.io.product.read_product()`
- [ ] Replace manual variable discovery with product DataTree structure
- [ ] Use `hypso.geometry.geometry` for ECEF/satellite position in 3D viz
- [ ] Use `hypso.geometry.bbox` for footprint extraction
- [ ] Use `hypso.io.provenance` for processing lineage instead of manual meta extraction
- [ ] Use `hypso.masks.sea_land_cloud` / `hypso.masks.flags` for masks
- [ ] Use `hypso.rgb` for RGB generation
- [ ] Use `hypso.io.naming.parse_product_name` for filename parsing
- [ ] Auto-discover AC methods from filenames using naming parser

---

## External Links Added to Report

Capture location links (below map):
- Google Maps: `https://www.google.com/maps/@{lat},{lon},10z`
- OpenStreetMap: `https://www.openstreetmap.org/#map=10/{lat}/{lon}`

## Map Provider

**MapLibre GL JS** (not Leaflet):
- CDN: `https://unpkg.com/maplibre-gl@3.6.2/dist/maplibre-gl.js`
- Tiles: OpenStreetMap raster tiles (no API key)
- Features: 2D flat + 3D globe projection toggle
- Footprint polygon drawn as GeoJSON fill+line layer

## 3D Geometry Visualization

Interactive 3D Plotly scene showing:
- Earth wireframe sphere (WGS84 ellipsoid)
- Target point (green)
- Satellite point + LOS line (blue)
- Sun direction ray (yellow)
- Nadir line (dashed grey)
- Capture footprint polygon on sphere surface

**Uses `hypso.geometry.geometry` for accurate ECEF calculations.**
