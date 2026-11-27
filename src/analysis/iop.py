"""Inherent Optical Properties (IOP) analysis module."""

import gc
import numpy as np
import matplotlib.pyplot as plt

from reports.figures import savefig, plot_map
from reports.interactive import spectrum_chart


def analyze_iop(capture, outdir):
    print(f"\n{'='*50}\n  L2B IOP Products\n{'='*50}")
    ds, names, lat, lon = capture.load_bgc("*.L2B.IOP.ocsmart.nc")
    groups = {}
    for n in names:
        if "_" not in n:
            continue
        base, wl = n.rsplit("_", 1)
        try:
            wl_f = float(wl)
        except ValueError:
            continue
        if base not in groups:
            groups[base] = {}
        groups[base][wl_f] = n
    print(f"  IOP groups: {sorted(groups.keys())}")

    # Individual IOP maps (NO subplots)
    for group, wls_dict in sorted(groups.items()):
        wls_sorted = sorted(wls_dict.keys())
        var = wls_dict[wls_sorted[len(wls_sorted) // 2]]
        arr = np.array(ds[var])
        fig, ax = plt.subplots(figsize=(10, 8))
        im = plot_map(
            ax,
            arr,
            lon,
            lat,
            title=f"{group} @ {var.split('_')[-1]} nm",
            cmap="viridis",
            range_key=group,
        )
        fig.colorbar(im, ax=ax, label=group, fraction=0.046)
        savefig(outdir / f"{group}_map.png")

    # Individual IOP spectra (NO subplots) with interactive charts
    for group, wls_dict in sorted(groups.items()):
        wls_sorted = sorted(wls_dict.keys())
        means = [float(np.nanmean(np.array(ds[wls_dict[w]]))) for w in wls_sorted]
        fig, ax = plt.subplots(figsize=(10, 5))
        ax.plot(wls_sorted, means, lw=1.5, marker="o", markersize=3, color="#4fc3f7")
        ax.set_xlabel("Wavelength (nm)")
        ax.set_ylabel(group)
        ax.set_title(f"{group} — Mean spectrum")
        ax.grid(True, alpha=0.3)
        savefig(outdir / f"{group}_spectrum.png")

        # Interactive chart
        chart_html = spectrum_chart(
            np.array(wls_sorted),
            [{"name": group, "y": means, "color": "#4fc3f7", "width": 2}],
            title=f"{group} — Mean spectrum",
            x_label="Wavelength (nm)",
            y_label=group,
            height=420,
        )
        chart_path = outdir / f"{group}_spectrum_chart.html"
        chart_path.write_text(chart_html)
        print(f"  Saved: {chart_path}")

        # Export IOP spectrum CSV
        csv_path = outdir / f"{group}_spectrum.csv"
        with open(csv_path, "w", newline="") as fh:
            import csv
            writer = csv.writer(fh)
            writer.writerow(["wavelength_nm", "mean_value"])
            for wl, val in zip(wls_sorted, means):
                writer.writerow([wl, val])
        print(f"  Saved: {csv_path}")

    ds.close()
    gc.collect()
    return {"groups": sorted(groups.keys()), "bands": len(next(iter(groups.values())))}
