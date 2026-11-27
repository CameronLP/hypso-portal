"""Bio-Geo-Chemical (BGC) analysis module."""

import gc
import numpy as np
import matplotlib.pyplot as plt

from reports.figures import savefig, plot_map


def analyze_bgc(capture, outdir):
    print(f"\n{'='*50}\n  L2B BGC Products\n{'='*50}")
    ds, names, lat, lon = capture.load_bgc("*.L2B.BGC.ocsmart.nc")
    print(f"  Variables: {names}")

    # Individual maps and histograms (NO subplots)
    for name in names:
        arr = np.array(ds[name])
        cmap = "YlGnBu" if "chlor" in name.lower() else "cividis"
        unit = "mg m⁻³" if "chlor" in name.lower() else "g m⁻³"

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

    # Scatter: Chl-a vs TSM (single panel, already fine)
    if "chlor_a_yoc" in names and "tsm_yoc" in names:
        chl = np.array(ds["chlor_a_yoc"])
        tsm = np.array(ds["tsm_yoc"])
        valid = ~np.isnan(chl) & ~np.isnan(tsm)
        if np.sum(valid) > 100:
            fig, ax = plt.subplots(figsize=(7, 6))
            ax.scatter(chl[valid], tsm[valid], s=1, alpha=0.3, c="#4fc3f7", label="Pixels")
            ax.set_xlabel("Chl-a (mg m⁻³)", color="#ccc")
            ax.set_ylabel("TSM (g m⁻³)", color="#ccc")
            ax.set_title("Chl-a vs TSM")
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
    if "chlor_a_yoc" in names and "tsm_yoc" in names:
        scatter_csv = outdir / "bgc_scatter.csv"
        chl = np.array(ds["chlor_a_yoc"])
        tsm = np.array(ds["tsm_yoc"])
        valid = ~np.isnan(chl) & ~np.isnan(tsm)
        if np.sum(valid) > 100:
            with open(scatter_csv, "w", newline="") as fh:
                writer = csv.writer(fh)
                writer.writerow(["chlor_a_mg_m3", "tsm_g_m3"])
                for c, t in zip(chl[valid], tsm[valid]):
                    writer.writerow([c, t])
            print(f"  Saved: {scatter_csv}")

    ds.close()
    gc.collect()
    return bgc_stats
