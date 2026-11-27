"""Aerosol Optical Depth (AOD) analysis module."""

import gc
import numpy as np
import matplotlib.pyplot as plt

from reports.figures import savefig, plot_map
from reports.interactive import spectrum_chart


def analyze_aod(capture, outdir, ac_name="ocsmart"):
    print(f"\n{'='*50}\n  Aerosol Optical Depth — {ac_name.upper()}\n{'='*50}")
    _, _, lat, lon, ds, _ = capture.load_spectral(f"*.L2A.RRS.{ac_name}.nc", "Rrs")
    aod_names = sorted(
        [v for v in ds.variables if v.startswith("aod_")],
        key=lambda n: float(n.split("_")[1]),
    )
    if len(aod_names) < 3:
        print("  No AOD variables found")
        ds.close()
        return
    print(f"  AOD bands: {len(aod_names)}")

    # AOD map at 560 nm
    target = 560.0
    aod_wls = np.array([float(n.split("_")[1]) for n in aod_names])
    nearest = aod_names[int(np.argmin(np.abs(aod_wls - target)))]
    arr = np.array(ds[nearest])
    fig, ax = plt.subplots(figsize=(10, 6))
    fig.suptitle("Aerosol Optical Depth", fontsize=16, color="#eeeeee")
    im = plot_map(
        ax,
        arr,
        lon,
        lat,
        title=f"AOD @ {nearest.split('_')[1]} nm",
        cmap="plasma",
        range_key=nearest,
    )
    fig.colorbar(im, ax=ax, label="AOD", fraction=0.046)
    savefig(outdir / "aod_map.png")

    # AOD spectrum (mean scene)
    fig, ax = plt.subplots(figsize=(10, 4))
    means = [float(np.nanmean(np.array(ds[n]))) for n in aod_names]
    ax.plot(aod_wls, means, lw=1.5, marker="o", markersize=3, color="#ff9f43")
    ax.set_xlabel("Wavelength (nm)")
    ax.set_ylabel("AOD")
    ax.set_title("Mean Aerosol Optical Depth")
    ax.grid(True, alpha=0.3)
    savefig(outdir / "aod_spectrum.png")

    # Interactive AOD chart
    chart_html = spectrum_chart(
        aod_wls,
        [{"name": "Mean AOD", "y": means, "color": "#ff9f43", "width": 2}],
        title="Mean Aerosol Optical Depth",
        x_label="Wavelength (nm)",
        y_label="AOD",
        height=420,
    )
    (outdir / "aod_spectrum_chart.html").write_text(chart_html)
    print(f"  Saved: {outdir / 'aod_spectrum_chart.html'}")

    ds.close()
    gc.collect()
