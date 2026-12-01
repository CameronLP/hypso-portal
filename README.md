# HYPSO Data Portal

**Web portal for browsing and visualising HYPSO hyperspectral imagery captures.**

Takes processed HYPSO-1/2 captures from the `hypso-package` pipeline and generates beautiful, interactive HTML reports with search, quality control, satellite geometry, and atmospheric correction comparisons.

## Features

- 📊 **Interactive HTML Reports** — Per-capture overview with maps, spectra, and statistics
- 🎭 **Quality & Masks** — Pixel classification (cloud, land, shadow) + per-product QC flags
- 🛰️ **Satellite Geometry** — TLE propagation, viewing angles, sub-satellite position
- 🌊 **Atmospheric Correction Comparison** — Side-by-side spectra from multiple AC processors
- 🌐 **Location Resolution** — Reverse geocoding of capture coordinates (BigDataCloud / Nominatim)
- 📚 **Citations** — BibTeX, APA, Chicago, IEEE, and plain-text formats
- 📦 **Data Downloads** — All products with footprint exports and TLE elements

## Quick Start

```bash
# Clone the repository
git clone https://github.com/CameronLP/hypso-portal.git
cd hypso-portal

# Install dependencies
pip install netCDF4 numpy matplotlib plotly Pillow

# Optional: Space-Track credentials for historical TLEs
cp .env.example .env
# Edit .env with your space-track.org credentials

# Generate a report
python src/hypso2_analyze.py path/to/capture.zip
```

## Architecture

```
hypso-portal/
├── src/
│   ├── hypso2_analyze.py       # Main entry point — orchestrates analysis + report
│   ├── reports/
│   │   ├── html_report.py      # Multi-page HTML report builder
│   │   └── figures.py          # Figure generation utilities
│   ├── tle_fetcher.py          # TLE retrieval (Space-Track + Celestrak)
│   └── lib/                    # Optional local packages (e.g. sgp4)
├── captures/                   # Processed captures (not in git)
├── plan/                       # Development plans and decisions
└── .env.example                # Credential template
```

## Report Structure

Each capture generates:

```
capture_name/
├── index.html                  # Overview with map, stats, gallery
├── quality.html                # Pixel masks + QC flags
├── geometry.html               # Viewing geometry + satellite position
├── metadata.html               # Full capture metadata
├── provenance.html             # Processing history
├── citation.html               # Citation in multiple formats
├── downloads.html              # Product files + TLE
├── info.html                   # Documentation + mission info
├── contact.html                # Data provider contact
├── masks/                      # Mask classification figures
├── spectral_analysis/          # Spectral plots
├── ocsmart/                    # OC-SMART products (per AC)
└── *.tle                       # Two-line element set
```

## Environment Variables

| Variable | Purpose |
|----------|---------|
| `SPACETRACK_IDENTITY` | Space-Track.org username |
| `SPACETRACK_PASSWORD` | Space-Track.org password |

> **Tip:** Register free at [space-track.org](https://www.space-track.org) for capture-time TLEs. Without credentials, the system falls back to Celestrak (latest TLE only).

## Requirements

- Python 3.10+
- `netCDF4`, `numpy`, `matplotlib`, `plotly`, `Pillow`
- Optional: `sgp4` (for satellite position propagation)
- Optional: `requests` (for TLE fetch)

## License

Copyright © NTNU SmallSat Lab. Open access for scientific and educational use.

## Contact

- 🌐 [hypso.space](https://hypso.space)
- 🛰️ [NTNU SmallSat Lab](https://www.ntnu.edu/smallsat)
- 🏛️ [Norwegian University of Science and Technology](https://www.ntnu.edu/)

## Website

`site/` is the website (home, explorer with map and 3D globe, datasets, captures, order), `portal/serve.py` serves it with the catalog that
hypso-workflow makes:

    python -m portal.serve --catalog ~/HYPSO/catalog      # http://127.0.0.1:8123, this machine only

Only files that the catalog lists can be downloaded. Everything is bundled; the street map layer is the only thing that needs the internet.

## Accounts

By invitation; looking needs none unless the server runs with `--require-login`. See `portal/accounts.py`.

    python3 -m portal.accounts invite NAME [--role viewer|member|admin]   # prints a one-time link
    python3 -m portal.accounts list|disable NAME|enable NAME|reset NAME|role NAME ROLE

The server listens on this machine only. For other machines put https in front and add `--host ... --behind-https`.
