"""Spectral analysis module: RGBs, spectra, stats."""

import csv
import gc
import numpy as np
import matplotlib.pyplot as plt

from reports.figures import savefig, make_rgb, add_scalebar, add_extent_labels
from reports.interactive import spectrum_chart
from config import RGB_COMBOS


def analyze_spectral(capture, glob, prefix, ylabel, outdir, label):
    print(f"\n{'='*50}\n  {label}\n{'='*50}")
    cube, wls, lat, lon, ds, var_names = capture.load_spectral(glob, prefix)
    print(f"  Bands: {len(var_names)}  |  Shape: {cube.shape}")

    extent = [
        float(np.nanmin(lon)),
        float(np.nanmax(lon)),
        float(np.nanmin(lat)),
        float(np.nanmax(lat)),
    ]

    # Visualization strategy differs by product type:
    #   - rhos: per-band stretch (valid over land+water, needs contrast)
    #   - Rrs: shared vmax (water-leaving only; physical ratios matter for
    #     ocean-color interpretation, and land pixels are invalid)
    vmax = None
    use_stretch = False
    if prefix == "Rrs":
        # RRS is a low-reflectance water product. The 99th percentile is often
        # dominated by cloud/glint outliers, so use the 95th for better contrast.
        g_idx = int(np.argmin(np.abs(wls - 560)))
        g_band = cube[:, :, g_idx]
        valid = g_band[np.isfinite(g_band)]
        if valid.size > 0:
            vmax = float(np.percentile(valid, 95)) * 1.2
            vmax = max(vmax, 1e-6)
    elif prefix == "rhos":
        use_stretch = True

    # Individual RGB composites (NO subplots)
    for r, g, b, name in RGB_COMBOS:
        rgb = make_rgb(cube, wls, r, g, b, stretch=use_stretch, vmax=vmax)
        fig, ax = plt.subplots(figsize=(10, 8))
        ax.imshow(rgb, extent=extent, origin="lower", interpolation="nearest")
        ax.set_title(f"{label} — {name} RGB ({r}, {g}, {b})")
        ax.set_xlabel("Longitude")
        ax.set_ylabel("Latitude")
        add_scalebar(ax, lat, lon)
        add_extent_labels(ax, lon, lat)
        safe_name = name.lower().replace(" ", "_")
        savefig(outdir / f"{prefix}_rgb_{safe_name}.png")

    # Mean spectrum — PNG + interactive chart
    mean = np.nanmean(cube.reshape(-1, cube.shape[-1]), axis=0)
    fig, ax = plt.subplots(figsize=(10, 5))
    ax.plot(wls, mean, lw=1.2, color="#4fc3f7", label="Mean")
    ax.set_xlabel("Wavelength (nm)")
    ax.set_ylabel(ylabel)
    ax.set_title(f"{label} — Mean Spectrum")
    ax.set_xlim(wls.min(), wls.max())
    ax.legend(loc="upper right")
    ax.grid(True, alpha=0.3)
    savefig(outdir / f"{prefix}_spectrum_mean.png")

    chart_html = spectrum_chart(
        wls,
        [{"name": "Mean", "y": mean, "color": "#4fc3f7", "width": 2}],
        title=f"{label} — Mean Spectrum",
        x_label="Wavelength (nm)",
        y_label=ylabel,
        height=420,
    )
    chart_path = outdir / f"{prefix}_spectrum_mean_chart.html"
    chart_path.write_text(chart_html)
    print(f"  Saved: {chart_path}")

    # Export mean spectrum CSV
    csv_path = outdir / f"{prefix}_spectrum_mean.csv"
    with open(csv_path, "w", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["wavelength_nm", "mean"])
        for wl, val in zip(wls, mean):
            writer.writerow([wl, val])
    print(f"  Saved: {csv_path}")

    # Std-dev spectrum — PNG + interactive chart
    std = np.nanstd(cube.reshape(-1, cube.shape[-1]), axis=0)
    fig, ax = plt.subplots(figsize=(10, 5))
    ax.plot(wls, std, lw=1.2, color="#ff6b6b", label="Std. dev.")
    ax.set_xlabel("Wavelength (nm)")
    ax.set_ylabel("Std. dev.")
    ax.set_title(f"{label} — Spectral Variability")
    ax.set_xlim(wls.min(), wls.max())
    ax.legend(loc="upper right")
    ax.grid(True, alpha=0.3)
    savefig(outdir / f"{prefix}_spectrum_std.png")

    chart_html = spectrum_chart(
        wls,
        [{"name": "Std. dev.", "y": std, "color": "#ff6b6b", "width": 2}],
        title=f"{label} — Spectral Variability",
        x_label="Wavelength (nm)",
        y_label="Std. dev.",
        height=420,
    )
    chart_path = outdir / f"{prefix}_spectrum_std_chart.html"
    chart_path.write_text(chart_html)
    print(f"  Saved: {chart_path}")

    # Export std spectrum CSV
    csv_path = outdir / f"{prefix}_spectrum_std.csv"
    with open(csv_path, "w", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["wavelength_nm", "std_dev"])
        for wl, val in zip(wls, std):
            writer.writerow([wl, val])
    print(f"  Saved: {csv_path}")

    # Sample pixel spectra — PNG + interactive chart
    h, w = cube.shape[:2]
    samples = [(h//4, w//4, "NW"), (h//2, w//2, "Center"), (3*h//4, 3*w//4, "SE")]
    fig, ax = plt.subplots(figsize=(10, 5))
    sample_colors = ["#4fc3f7", "#50fa7b", "#ff9f43"]
    traces = []
    for idx, (l, s, name) in enumerate(samples):
        ax.plot(wls, cube[l, s, :], lw=1, label=f"{name} [{l},{s}]")
        traces.append({
            "name": f"{name} [{l},{s}]",
            "y": cube[l, s, :],
            "color": sample_colors[idx % len(sample_colors)],
            "width": 1.5,
        })
    ax.set_xlabel("Wavelength (nm)")
    ax.set_ylabel(ylabel)
    ax.set_title(f"{label} — Sample Pixel Spectra")
    ax.set_xlim(wls.min(), wls.max())
    ax.legend(loc="upper right")
    ax.grid(True, alpha=0.3)
    savefig(outdir / f"{prefix}_sample.png")

    chart_html = spectrum_chart(
        wls,
        traces,
        title=f"{label} — Sample Pixel Spectra",
        x_label="Wavelength (nm)",
        y_label=ylabel,
        height=420,
    )
    chart_path = outdir / f"{prefix}_sample_chart.html"
    chart_path.write_text(chart_html)
    print(f"  Saved: {chart_path}")

    # Export CSV
    csv_path = outdir / f"{prefix}_sample.csv"
    with open(csv_path, "w", newline="") as fh:
        writer = csv.writer(fh)
        header = ["wavelength_nm"] + [f"{name}_{l}_{s}" for l, s, name in samples]
        writer.writerow(header)
        for i, wl in enumerate(wls):
            writer.writerow([wl] + [cube[l, s, i] for l, s, _ in samples])
    print(f"  Saved: {csv_path}")

    stats = {
        "bands": len(var_names),
        "shape": cube.shape,
        "min": float(np.nanmin(cube)),
        "max": float(np.nanmax(cube)),
        "mean": float(np.nanmean(cube)),
        "median": float(np.nanmedian(cube)),
        "std": float(np.nanstd(cube)),
    }
    ds.close()
    del cube
    gc.collect()
    return stats
