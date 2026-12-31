"""Bio-Geo-Chemical (BGC) analysis module."""

import gc
import os
import re
from pathlib import Path
import numpy as np
import matplotlib.pyplot as plt

from reports.figures import savefig, plot_map


SETTING = Path(__file__).resolve().parents[2] / "portal" / "build" / "products.yaml"   # the portal's kinds of variables


def _kinds() -> dict:
    """products.yaml's kinds (HYPSO_PORTAL_PRODUCTS: another file); without it the ones of chl and suspended matter."""
    try:
        import yaml
        path = Path(os.environ.get("HYPSO_PORTAL_PRODUCTS") or SETTING)
        return yaml.safe_load(path.read_text(encoding="utf-8")).get("kinds") or {}
    except (OSError, ImportError, AttributeError, ValueError):
        return {"chl": {"variables": "^(chlor_a|chla$|chl_)", "units": "mg m⁻³"}, "spm": {"variables": "^(tsm|spm)", "units": "g m⁻³"}}


KINDS = _kinds()


def kind(name: str) -> str:
    """The kind of a BGC variable (products.yaml kinds), whatever the AC tool calls it; "other" when none matches."""
    return next((k for k, v in KINDS.items() if v.get("variables") and re.search(v["variables"], name, re.I)), "other")


CMAPS = {"chl": "YlGnBu", "spm": "cividis", "ndci": "RdYlGn_r", "vi": "RdYlGn"}


def units(name: str) -> str:
    return (KINDS.get(kind(name)) or {}).get("units", "")


def analyze_bgc(capture, outdir, ac_name="ocsmart", group="BGC"):
    """The L2B BGC of one AC method (``*.L2B.BGC.<ac_name>.nc``): a map and a histogram per variable, chl against
    suspended matter, statistics. ``outdir``: the method's own folder. group: another L2B group of maps, the same way
    (LANDVI: NDVI, EVI and SAVI, ``*.L2B.LANDVI.<correction>.nc``)."""
    print(f"\n{'='*50}\n  L2B {group} Products ({ac_name})\n{'='*50}")
    ds, names, lat, lon = capture.load_bgc(f"*.L2B.{group}.{ac_name}.nc")
    names = [n for n in names if not n.endswith("flags")]                  # quality flags: not a BGC quantity
    print(f"  Variables: {names}")

    # Individual maps and histograms (NO subplots)
    for name in names:
        arr = np.array(ds[name])
        cmap, unit = CMAPS.get(kind(name), "viridis"), units(name)

        # Map
        fig, ax = plt.subplots(figsize=(10, 8))
        im = plot_map(
            ax,
            arr,
            lon,
            lat,
            title=name.replace("_", " ") + " map",
            cmap=cmap,
            range_key=name,
        )
        fig.colorbar(im, ax=ax, label=unit, fraction=0.046)
        savefig(outdir / f"{name}_map.png")

        # Histogram
        vals = arr[~np.isnan(arr)]
        fig, ax = plt.subplots(figsize=(8, 5))
        ax.hist(vals, bins=80, log=True, edgecolor="none", color="#4fc3f7")
        ax.set_xlabel(unit)
        ax.set_ylabel("Pixel count")
        ax.set_title(f"{name.replace('_', ' ')} histogram")
        ax.grid(True, alpha=0.3)
        savefig(outdir / f"{name}_hist.png")

    # Scatter: Chl-a vs suspended matter, the first of each this method has (OC-SMART: YOC's)
    chl_name = "chlor_a_yoc" if "chlor_a_yoc" in names else next((n for n in names if kind(n) == "chl"), None)
    tsm_name = next((n for n in names if kind(n) == "spm"), None)
    if chl_name and tsm_name:
        chl = np.array(ds[chl_name])
        tsm = np.array(ds[tsm_name])
        valid = ~np.isnan(chl) & ~np.isnan(tsm)
        if np.sum(valid) > 100:
            fig, ax = plt.subplots(figsize=(7, 6))
            ax.scatter(chl[valid], tsm[valid], s=1, alpha=0.3, c="#4fc3f7", label="Pixels")
            ax.set_xlabel(f"{chl_name} (mg m⁻³)", color="#ccc")
            ax.set_ylabel(f"{tsm_name} (g m⁻³)", color="#ccc")
            ax.set_title(f"Chl-a vs suspended matter, {ac_name}")
            ax.set_xscale("log")
            ax.set_yscale("log")
            ax.legend(loc="upper left")
            ax.grid(True, alpha=0.3)
            savefig(outdir / "bgc_scatter.png")

    bgc_stats = {
        name: {
            "min": float(np.nanmin(np.array(ds[name]))),
            "max": float(np.nanmax(np.array(ds[name]))),
            "mean": float(np.nanmean(np.array(ds[name]))),
            "median": float(np.nanmedian(np.array(ds[name]))),
            "std": float(np.nanstd(np.array(ds[name]))),
        }
        for name in names
    }

    # Export BGC stats CSV
    import csv
    csv_path = outdir / "bgc_stats.csv"
    with open(csv_path, "w", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["variable", "min", "max", "mean", "median", "std"])
        for name, s in bgc_stats.items():
            writer.writerow([name, s["min"], s["max"], s["mean"], s["median"], s["std"]])
    print(f"  Saved: {csv_path}")

    # Export scatter data if available
    if chl_name and tsm_name:
        scatter_csv = outdir / "bgc_scatter.csv"
        chl = np.array(ds[chl_name])
        tsm = np.array(ds[tsm_name])
        valid = ~np.isnan(chl) & ~np.isnan(tsm)
        if np.sum(valid) > 100:
            with open(scatter_csv, "w", newline="") as fh:
                writer = csv.writer(fh)
                writer.writerow([f"{chl_name}_mg_m3", f"{tsm_name}_g_m3"])
                for c, t in zip(chl[valid], tsm[valid]):
                    writer.writerow([c, t])
            print(f"  Saved: {scatter_csv}")

    ds.close()
    gc.collect()
    return bgc_stats
