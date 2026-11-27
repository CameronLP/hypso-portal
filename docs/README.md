# Hypso-2 Interactive Analysis Tools

GUI + batch analysis for HYPSO-2 hyperspectral satellite captures (NetCDF zip bundles).

## Quick Start

```bash
cd ~/Projects/hypso2-analysis

# One-time dependency install
python3 -m pip install --user -r requirements.txt

# Launch the GUI
./run.sh ~/Nedlastinger/koreanCalValES27_2026-10-09T02-30-54Z.zip
```

Or create a terminal alias:
```bash
alias hypso2='~/Projects/hypso2-analysis/run.sh'
hypso2 ~/Nedlastinger/some_capture.zip
```

## Scripts

| Script | Purpose | Interactive? |
|--------|---------|-------------|
| `src/hypso2_gui.py` | Full GUI — RGB viewer, spectra, BGC/IOP maps | ✅ Yes |
| `src/hypso2_analyze.py` | Batch analysis → PNGs + JSON report | ❌ No |

## GUI Features

- **RGB viewer** with matplotlib zoom/pan toolbar
- **Wavelength pickers** (350–800 nm) for R, G, B channels
- **Click-to-spectrum** — click any pixel → instant 120-band spectrum plot
- **Product tabs** — switch between L1D rhot, L2A RRS, L2A RHOS
- **BGC/IOP maps** — georeferenced scatter maps (Chl-a, TSM, IOPs) on lat/lon
- **Variable picker** — switch between any L2B variable
- **Export to CSV** — save any clicked spectrum

## Structure

```
hypso2-analysis/
├── run.sh              ← launcher (handles Wayland, deps)
├── requirements.txt    ← Python dependencies
├── src/
│   ├── hypso2_gui.py   ← interactive GUI
│   └── hypso2_analyze.py
├── data/               ← put capture zips here
└── output/             ← exported PNGs, CSVs, reports
```

## Troubleshooting

### `No module named 'xarray'` / missing deps
Your terminal's `python3` doesn't have the packages. Make sure you installed with the **same Python** you run the script with:

```bash
which python3
python3 -m pip install --user -r requirements.txt
```

If you have multiple Python installations (e.g. conda, pyenv, flatpak), use the full path:

```bash
/usr/bin/python3 -m pip install --user -r requirements.txt
/usr/bin/python3 src/hypso2_gui.py path/to/capture.zip
```

### GUI window doesn't appear
Force the Qt Wayland backend:
```bash
QT_QPA_PLATFORM=wayland python3 src/hypso2_gui.py path/to/capture.zip
```
Or try X11 fallback:
```bash
QT_QPA_PLATFORM=xcb python3 src/hypso2_gui.py path/to/capture.zip
```

### Takes a long time to load
The first run extracts the zip (~2.5 GB) and loads three 120-band NetCDF cubes into memory (~600 MB). Subsequent runs are instant if the extracted folder exists.

## Feature Roadmap

- [ ] Pixel flag overlay (cloud/land/mask badges)
- [ ] Side-by-side product comparison
- [ ] Wavelength slider / single-band explorer
- [ ] Custom band ratio calculator (NDCI, etc.)
- [ ] Drag-and-drop ZIP loading
- [ ] GeoTIFF export
- [ ] Dark/light theme toggle
