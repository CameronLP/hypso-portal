"""L1D vs L2A and cross-AC comparison module."""

import gc
import numpy as np
import matplotlib.pyplot as plt

from reports.figures import savefig, make_rgb, add_scalebar, add_extent_labels
from reports.interactive import spectrum_chart


def analyze_comparison(capture, outdir, ac_name="ocsmart", qty="RRS"):
    """Legacy L1D vs single L2A comparison (per-AC)."""
    print(f"\n{'='*50}\n  L1D vs L2A Comparison ({ac_name.upper()} {qty})\n{'='*50}")
    cube_rhot, wls_r, lat, lon, ds_r, _ = capture.load_spectral("*.L1D.nc", "rhot")
    glob = f"*.L2A.{qty}.{ac_name}.nc"
    prefix = "Rrs" if qty == "RRS" else qty.lower()
    cube_l2, wls_l2, _, _, ds_l2, _ = capture.load_spectral(glob, prefix)

    extent = [
        float(np.nanmin(lon)),
        float(np.nanmax(lon)),
        float(np.nanmin(lat)),
        float(np.nanmax(lat)),
    ]

    rgb_rhot = make_rgb(cube_rhot, wls_r, 640, 560, 480)

    # RRS (water-only): shared vmax preserves physical color ratios.
    # RHOS (surface reflectance): per-band stretch for better land contrast.
    if qty == "RRS":
        # Use 95th percentile so water contrast isn't dominated by glint/outliers
        g_idx = int(np.argmin(np.abs(wls_l2 - 560)))
        g_band = cube_l2[:, :, g_idx]
        valid = g_band[np.isfinite(g_band)]
        l2_vmax = float(np.percentile(valid, 95)) * 1.2 if valid.size > 0 else 0.05
        rgb_l2 = make_rgb(cube_l2, wls_l2, 640, 560, 480, vmax=l2_vmax)
    else:
        rgb_l2 = make_rgb(cube_l2, wls_l2, 640, 560, 480, stretch=True)

    ac_lower = ac_name.lower()

    # L1D RGB
    fig, ax = plt.subplots(figsize=(10, 8))
    ax.imshow(rgb_rhot, extent=extent, origin="lower", interpolation="nearest")
    ax.set_title("L1D rhot (Natural RGB)")
    ax.set_xlabel("Longitude")
    ax.set_ylabel("Latitude")
    add_scalebar(ax, lat, lon)
    add_extent_labels(ax, lon, lat)
    savefig(outdir / f"comparison_rgb_l1d_{ac_lower}.png")

    # L2A RGB
    fig, ax = plt.subplots(figsize=(10, 8))
    ax.imshow(rgb_l2, extent=extent, origin="lower", interpolation="nearest")
    ax.set_title(f"L2A {qty.upper()} — {ac_name.upper()} (Natural RGB)")
    ax.set_xlabel("Longitude")
    ax.set_ylabel("Latitude")
    add_scalebar(ax, lat, lon)
    add_extent_labels(ax, lon, lat)
    savefig(outdir / f"comparison_rgb_l2a_{ac_lower}.png")

    # Difference map
    diff = rgb_rhot[:, :, 1] - rgb_l2[:, :, 1]
    fig, ax = plt.subplots(figsize=(10, 8))
    im = ax.imshow(
        diff, extent=extent, origin="lower", cmap="RdBu_r", vmin=-0.5, vmax=0.5, interpolation="nearest"
    )
    ax.set_title(f"Difference (L1D - {ac_name.upper()})")
    ax.set_xlabel("Longitude")
    ax.set_ylabel("Latitude")
    add_scalebar(ax, lat, lon)
    add_extent_labels(ax, lon, lat)
    fig.colorbar(im, ax=ax, label="Reflectance difference", fraction=0.046)
    savefig(outdir / f"comparison_rgb_diff_{ac_lower}.png")

    # Mean spectra overlay
    fig, ax = plt.subplots(figsize=(10, 4))
    m_rhot = np.nanmean(cube_rhot.reshape(-1, cube_rhot.shape[-1]), axis=0)
    m_l2 = np.nanmean(cube_l2.reshape(-1, cube_l2.shape[-1]), axis=0)
    ax.plot(wls_r, m_rhot, lw=1.2, label="L1D rhot", color="#ff6b6b")
    ax.plot(wls_l2, m_l2, lw=1.2, label=f"L2A {qty.upper()} ({ac_name.upper()})", color="#4fc3f7")
    ax.set_xlabel("Wavelength (nm)")
    ax.set_ylabel("Reflectance")
    ax.set_title("L1D vs L2A — Mean Spectra")
    ax.set_xlim(wls_r.min(), wls_r.max())
    ax.legend(loc="upper right")
    ax.grid(True, alpha=0.3)
    savefig(outdir / f"comparison_spectra_{ac_lower}.png")

    # Interactive comparison chart
    chart_html = spectrum_chart(
        wls_r,
        [
            {"name": "L1D rhot", "y": m_rhot, "color": "#ff6b6b", "width": 1.5},
            {"name": f"L2A {qty.upper()} ({ac_name.upper()})", "y": m_l2, "color": "#4fc3f7", "width": 1.5},
        ],
        title="L1D vs L2A — Mean Spectra",
        x_label="Wavelength (nm)",
        y_label="Reflectance",
        height=420,
    )
    (outdir / f"comparison_spectra_chart_{ac_lower}.html").write_text(chart_html)
    print(f"  Saved: {outdir / f'comparison_spectra_chart_{ac_lower}.html'}")

    ds_r.close()
    ds_l2.close()
    del cube_rhot, cube_l2
    gc.collect()


def analyze_comparison_ac(capture, outdir, level, quantity, ac_names):
    """Compare the same quantity across multiple AC processors.

    Parameters
    ----------
    capture : CaptureData
    outdir : Path
    level : str
        "L2A" or "L2B"
    quantity : str
        e.g. "RRS", "RHOS", "BGC", "IOP"
    ac_names : list[str]
        List of AC processor names to compare.
    """
    print(f"  Comparing {quantity} across: {', '.join(ac_names)}")

    if quantity in ("RRS", "RHOS"):
        _compare_spectral(capture, outdir, level, quantity, ac_names)
    elif quantity == "BGC":
        _compare_bgc(capture, outdir, ac_names)
    elif quantity == "IOP":
        _compare_iop(capture, outdir, ac_names)


def _compare_spectral(capture, outdir, level, quantity, ac_names):
    """Compare spectral cubes (RRS/RHOS) across ACs."""
    # Load all cubes
    cubes = {}
    wls_all = {}
    lat = lon = None

    for ac in ac_names:
        glob = f"*.{level}.{quantity}.{ac}.nc"
        prefix = "Rrs" if quantity == "RRS" else "rhos"
        try:
            cube, wls, lat, lon, ds, names = capture.load_spectral(glob, prefix)
            cubes[ac] = cube
            wls_all[ac] = wls
            ds.close()
        except FileNotFoundError:
            print(f"    Missing: {glob}")
            continue

    if len(cubes) < 2:
        print("  Need ≥2 ACs for comparison; skipping")
        return

    extent = [
        float(np.nanmin(lon)),
        float(np.nanmax(lon)),
        float(np.nanmin(lat)),
        float(np.nanmax(lat)),
    ]

    colors = ["#ff6b6b", "#4fc3f7", "#50fa7b", "#ff9f43", "#bd93f9", "#f1fa8c"]

    # Data-driven shared max for L2 products (green-band 99th percentile)
    vmax_per_ac = {}
    if level == "L2A":
        for ac, cube in cubes.items():
            wls = wls_all[ac]
            g_idx = int(np.argmin(np.abs(wls - 560)))
            g_band = cube[:, :, g_idx]
            valid = g_band[np.isfinite(g_band)]
            vmax_per_ac[ac] = float(np.percentile(valid, 99)) * 1.2 if valid.size > 0 else None

    # Individual RGB per AC
    for ac, cube in cubes.items():
        rgb = make_rgb(cube, wls_all[ac], 640, 560, 480, vmax=vmax_per_ac.get(ac))
        fig, ax = plt.subplots(figsize=(10, 8))
        ax.imshow(rgb, extent=extent, origin="lower", interpolation="nearest")
        ax.set_title(f"{level} {quantity} — {ac.upper()} (Natural RGB)")
        ax.set_xlabel("Longitude")
        ax.set_ylabel("Latitude")
        add_scalebar(ax, lat, lon)
        add_extent_labels(ax, lon, lat)
        savefig(outdir / f"{ac}_rgb.png")

    # Mean spectra overlay (all ACs on one plot)
    fig, ax = plt.subplots(figsize=(10, 4))
    for i, (ac, cube) in enumerate(sorted(cubes.items())):
        wls = wls_all[ac]
        mean = np.nanmean(cube.reshape(-1, cube.shape[-1]), axis=0)
        ax.plot(wls, mean, lw=1.2, label=ac.upper(), color=colors[i % len(colors)])
    ax.set_xlabel("Wavelength (nm)")
    ax.set_ylabel(f"{quantity}")
    ax.set_title(f"{level} {quantity} — Mean Spectra Comparison")
    ax.legend(loc="upper right")
    ax.grid(True, alpha=0.3)
    savefig(outdir / "comparison_spectra.png")

    # Pairwise difference maps (if exactly 2 ACs)
    if len(cubes) == 2:
        acs = list(cubes.keys())
        c1, c2 = cubes[acs[0]], cubes[acs[1]]
        w1, w2 = wls_all[acs[0]], wls_all[acs[1]]
        # Use nearest common band ~560 nm for diff
        b1 = int(np.argmin(np.abs(w1 - 560)))
        b2 = int(np.argmin(np.abs(w2 - 560)))
        diff = c1[:, :, b1] - c2[:, :, b2]

        fig, ax = plt.subplots(figsize=(10, 8))
        im = ax.imshow(
            diff, extent=extent, origin="lower", cmap="RdBu_r",
            vmin=-0.1, vmax=0.1, interpolation="nearest"
        )
        ax.set_title(f"Difference: {acs[0].upper()} − {acs[1].upper()} (@ ~560 nm)")
        ax.set_xlabel("Longitude")
        ax.set_ylabel("Latitude")
        add_scalebar(ax, lat, lon)
        add_extent_labels(ax, lon, lat)
        fig.colorbar(im, ax=ax, label="Reflectance difference", fraction=0.046)
        savefig(outdir / "ac_difference.png")

    # Cleanup
    for cube in cubes.values():
        del cube
    gc.collect()


def _compare_bgc(capture, outdir, ac_names):
    """Compare BGC variables across ACs (if multiple ACs produce BGC)."""
    print(f"  BGC comparison across {ac_names} not yet implemented")


def _compare_iop(capture, outdir, ac_names):
    """Compare IOP variables across ACs (if multiple ACs produce IOP)."""
    print(f"  IOP comparison across {ac_names} not yet implemented")
