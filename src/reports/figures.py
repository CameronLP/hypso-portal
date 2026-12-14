"""Figure export helpers and captions."""

from pathlib import Path
import matplotlib.pyplot as plt

from config import FIGURE_DPI, MATPLOTLIB_RC, DEFAULT_COLORBAR_RANGES

plt.rcParams.update(MATPLOTLIB_RC)


FIGURE_CAPTIONS = {
    # ── L1C (individual files — no subplots) ──────────────────────────────────
    "rhot_rgb_natural.png": (
        "L1C — Natural RGB",
        "Natural-color RGB (red ~640 nm, green ~560 nm, blue ~480 nm) of top-of-atmosphere radiance. "
        "Useful for visual scene interpretation and identifying land, water, and cloud features.",
    ),
    "rhot_rgb_coastal.png": (
        "L1C — Coastal RGB",
        "Coastal-band false-color RGB (green ~560 nm, cyan ~490 nm, violet ~430 nm) of top-of-atmosphere radiance. "
        "Shorter wavelengths penetrate water better, making this useful for coastal and shallow-water features.",
    ),
    "rhot_rgb_rededge.png": (
        "L1C — Red-Edge RGB",
        "Red-edge false-color RGB (red-edge ~700 nm, orange ~600 nm, cyan ~500 nm) sensitive to vegetation stress and chlorophyll content.",
    ),
    "rhot_spectrum_mean.png": (
        "L1C — Mean Spectrum",
        "Mean top-of-atmosphere spectrum across all valid pixels. Peaks and slopes indicate atmospheric and surface contributions.",
    ),
    "rhot_spectrum_std.png": (
        "L1C — Spectral Variability",
        "Standard deviation of the spectrum showing scene heterogeneity. High variability indicates mixed water types or cloud edges.",
    ),
    "rhot_sample.png": (
        "L1C — Sample Pixel Spectra",
        "Spectra from three representative pixels (NW corner, center, SE corner). "
        "Comparison reveals spatial variability and dominant scene types.",
    ),
    # ── L2A RRS (individual files — no subplots) ──────────────────────────────
    "Rrs_rgb_natural.png": (
        "L2A RRS — Natural RGB",
        "Natural-color RGB of remote-sensing reflectance (Rrs), corrected for atmospheric effects. "
        "Brighter green/blue tones indicate higher phytoplankton or sediment content.",
    ),
    "Rrs_rgb_coastal.png": (
        "L2A RRS — Coastal RGB",
        "Coastal-band false-color RGB (green ~560 nm, cyan ~490 nm, violet ~430 nm) of Rrs. "
        "Shorter wavelengths penetrate water better, highlighting shallow-water and coastal features after atmospheric correction.",
    ),
    "Rrs_rgb_rededge.png": (
        "L2A RRS — Red-Edge RGB",
        "Red-edge false-color RGB (red-edge ~700 nm, orange ~600 nm, cyan ~500 nm) of Rrs. "
        "Sensitive to vegetation and chlorophyll content in surface waters.",
    ),
    "Rrs_spectrum_mean.png": (
        "L2A RRS — Mean Spectrum",
        "Mean water-leaving reflectance spectrum. Chlorophyll absorption causes the dip near 665 nm; "
        "the peak near 700 nm is related to phytoplankton fluorescence.",
    ),
    "Rrs_spectrum_std.png": (
        "L2A RRS — Spectral Variability",
        "Standard deviation of Rrs showing spatial heterogeneity in water optical properties.",
    ),
    "Rrs_sample.png": (
        "L2A RRS — Sample Pixel Spectra",
        "Per-pixel Rrs spectra show spatial differences in water optical properties. "
        "Curves with low blue reflectance and high green/red often indicate productive waters.",
    ),
    # ── L2A RHOS (individual files — no subplots) ─────────────────────────────
    "rhos_rgb_natural.png": (
        "L2A RHOS — Natural RGB",
        "Surface reflectance (rhos) natural-color RGB with full atmospheric correction including aerosols. "
        "Useful for direct comparison with in-situ or other satellite products.",
    ),
    "rhos_rgb_coastal.png": (
        "L2A RHOS — Coastal RGB",
        "Coastal-band false-color RGB (green ~560 nm, cyan ~490 nm, violet ~430 nm) of surface reflectance. "
        "Shorter wavelengths penetrate water better, highlighting shallow-water features.",
    ),
    "rhos_rgb_rededge.png": (
        "L2A RHOS — Red-Edge RGB",
        "Red-edge false-color RGB (red-edge ~700 nm, orange ~600 nm, cyan ~500 nm) of surface reflectance. "
        "Sensitive to vegetation and chlorophyll content.",
    ),
    "rhos_spectrum_mean.png": (
        "L2A RHOS — Mean Spectrum",
        "Mean surface reflectance. In clear water, expect low overall reflectance with a blue peak.",
    ),
    "rhos_spectrum_std.png": (
        "L2A RHOS — Spectral Variability",
        "Standard deviation of surface reflectance indicating scene heterogeneity.",
    ),
    "rhos_sample.png": (
        "L2A RHOS — Sample Pixel Spectra",
        "Sample pixel surface reflectance spectra for spatial comparison.",
    ),
    # ── Comparison (individual files — no subplots) ───────────────────────────
    "comparison_rgb_l1c.png": (
        "L1C — Natural RGB",
        "Top-of-atmosphere natural-color RGB. Used as the reference before atmospheric correction.",
    ),
    "comparison_rgb_l2a.png": (
        "L2A — Natural RGB",
        "Atmospherically corrected natural-color RGB. Should show clearer water features compared to L1C.",
    ),
    "comparison_rgb_diff.png": (
        "Atmospheric Correction Difference",
        "Difference map (L1C - L2A) highlighting where atmospheric correction changed the signal most. "
        "Large differences over water indicate strong aerosol or Rayleigh scattering removal.",
    ),
    "comparison_spectra.png": (
        "L1C vs L2A — Mean Spectra",
        "Overlay of L1C (red) and L2A Rrs (blue) mean spectra. "
        "L2A should be lower and flatter in the near-infrared, indicating successful atmospheric correction.",
    ),
    # ── AOD ───────────────────────────────────────────────────────────────────
    "aod_map.png": (
        "AOD Map",
        "Aerosol Optical Depth at 560 nm. Higher values indicate hazy or dusty conditions. "
        "Typical clear-sky marine AOD is < 0.1.",
    ),
    "aod_spectrum.png": (
        "AOD Spectrum",
        "Mean AOD across all wavelengths. A smooth decline from blue to NIR is typical for maritime aerosols. "
        "Sudden spikes may indicate dust or absorbing aerosols.",
    ),
    # ── Indices ───────────────────────────────────────────────────────────────
    "ndci_map.png": (
        "NDCI — Chlorophyll Proxy",
        "Normalized Difference Chlorophyll Index enhances chlorophyll absorption at 665 nm versus the 705 nm reflectance peak; "
        "positive values indicate higher chlorophyll.",
    ),
    "fai_map.png": (
        "FAI — Floating Algae Proxy",
        "Floating Algae Index proxy highlights floating algae or cyanobacterial blooms on the water surface.",
    ),
    # ── BGC (individual files — no subplots) ──────────────────────────────────
    "chlor_a_yoc_map.png": (
        "Chl-a Map",
        "Chlorophyll-a concentration (mg m⁻³) derived by the YOC algorithm. "
        "Primary phytoplankton pigment indicator.",
    ),
    "chlor_a_yoc_hist.png": (
        "Chl-a Distribution",
        "Histogram of Chlorophyll-a concentrations. A right-skewed distribution is typical for oligotrophic waters.",
    ),
    "tsm_yoc_map.png": (
        "TSM Map",
        "Total Suspended Matter (g m⁻³) indicating sediments, organic particles, and algae in the water column.",
    ),
    "tsm_yoc_hist.png": (
        "TSM Distribution",
        "Histogram of Total Suspended Matter concentrations.",
    ),
    "bgc_scatter.png": (
        "Chl-a vs TSM Scatter",
        "Log-log scatter of Chlorophyll-a versus Total Suspended Matter. "
        "High TSM with low Chl suggests sediment-dominated waters; high Chl with moderate TSM indicates blooms.",
    ),
    # ── IOP (individual files — no subplots) ──────────────────────────────────
    "aph_map.png": (
        "aph Map — Phytoplankton Absorption",
        "Phytoplankton absorption coefficient at a representative wavelength. Higher values indicate more chlorophyll.",
    ),
    "aph_spectrum.png": (
        "aph Spectrum",
        "Mean phytoplankton absorption spectrum. Peaks near 440 and 675 nm correspond to chlorophyll absorption.",
    ),
    "adg_map.png": (
        "adg Map — CDOM + Detrital Absorption",
        "Colored dissolved organic matter (CDOM) plus detrital absorption at a representative wavelength.",
    ),
    "adg_spectrum.png": (
        "adg Spectrum",
        "Mean CDOM + detrital absorption spectrum. Typically decreases exponentially with wavelength.",
    ),
    "bbp_map.png": (
        "bbp Map — Particulate Backscattering",
        "Particulate backscattering coefficient at a representative wavelength. Indicates particle concentration.",
    ),
    "bbp_spectrum.png": (
        "bbp Spectrum",
        "Mean particulate backscattering spectrum. Relatively flat or slightly decreasing with wavelength.",
    ),
    "apg_map.png": (
        "apg Map — Total Particulate Absorption",
        "Total particulate absorption (phytoplankton + detrital) at a representative wavelength.",
    ),
    "apg_spectrum.png": (
        "apg Spectrum",
        "Mean total particulate absorption spectrum. Shows combined phytoplankton and detrital absorption features.",
    ),
    "bp_map.png": (
        "bp Map — Total Scattering",
        "Total scattering coefficient at a representative wavelength. Higher values indicate more particles in the water.",
    ),
    "bp_spectrum.png": (
        "bp Spectrum",
        "Mean total scattering spectrum. Generally decreases with wavelength.",
    ),
    # ── Masks (individual files — no subplots) ────────────────────────────────
    "mask_rgb.png": (
        "Natural RGB (L2A RRS)",
        "Reference natural-color RGB used as the base for mask overlay.",
    ),
    "mask_overlay.png": (
        "Mask Overlay on RGB",
        "Natural RGB composite with semi-transparent mask overlays. "
        "White = clouds, brown = land, red = saturated, magenta = corrupted lines. Use this to assess data quality and coverage.",
    ),
    "cloud_mask.png": (
        "Cloud Mask",
        "Binary cloud mask from OC-SMART pixel_flags. White pixels are flagged as cloud and excluded from water analysis.",
    ),
    "saturated_mask.png": (
        "Saturated Mask",
        "Saturated pixels: excluded from water products.",
    ),
    "land_mask.png": (
        "Land Mask",
        "Binary land mask. Land pixels are excluded from bio-optical product calculations.",
    ),
    "mask_pie.png": (
        "Scene Pixel Classification",
        "Proportion of each pixel type in the scene. Water (no flag set) is the category the bio-optical algorithms use.",
    ),
    "mask_spectra.png": (
        "Mean Spectrum by Surface Type",
        "Mean spectra for water (no flag set), all valid pixels, and land (if present). "
        "Helps validate that water spectra are physically reasonable.",
    ),
}


def get_range(name):
    """Return (vmin, vmax) for a variable name, or None if not known."""
    if name in DEFAULT_COLORBAR_RANGES:
        return DEFAULT_COLORBAR_RANGES[name]
    base = name.split("_")[0]
    if base in DEFAULT_COLORBAR_RANGES:
        return DEFAULT_COLORBAR_RANGES[base]
    return None


def get_caption(fname):
    """Return (title, description) for a figure file name (handles subdirs)."""
    from pathlib import Path
    basename = Path(fname).name
    if basename in FIGURE_CAPTIONS:
        return FIGURE_CAPTIONS[basename]
    # Strip known per-AC suffixes and try generic caption
    for suffix in ("_ocsmart", "_machi", "_polymer"):
        if basename.endswith(suffix + ".png") or basename.endswith(suffix + ".html"):
            generic = basename.replace(suffix, "")
            if generic in FIGURE_CAPTIONS:
                title, desc = FIGURE_CAPTIONS[generic]
                # Append AC name to title
                ac_name = suffix.replace("_", "").upper()
                title = title.replace("L2A", f"L2A ({ac_name})")
                return title, desc
    title = basename.replace(".png", "").replace("_", " ").title()
    return title, ""


def savefig(path, fig=None, dpi=None):
    if dpi is None:
        dpi = FIGURE_DPI
    if fig is None:
        fig = plt.gcf()
    fig.savefig(path, dpi=dpi, bbox_inches="tight", facecolor="#1e1e1e", edgecolor="none")
    print(f"  Saved: {path}")
    plt.close(fig)


def make_rgb(cube, wls, r, g, b, stretch=True, gamma=2.2, vmax=None):
    """Build gamma-corrected RGB from a data cube.

    Parameters
    ----------
    cube : np.ndarray
        (lines, samples, bands) data cube.
    wls : np.ndarray
        Wavelength vector matching the last axis of *cube*.
    r, g, b : float
        Target centre-wavelengths for red, green, and blue channels.
    stretch : bool
        Apply 1st–99th percentile stretch per band. Ignored if *vmax* is given.
    gamma : float
        Gamma correction exponent (default 2.2 for perceptual rendering).
    vmax : float | None
        Fixed physical maximum for all bands. Use this for L2 products (e.g.
        0.05 for RRS, 0.1 for RHOS) to preserve color ratios. When given,
        values are clipped to [0, vmax] and linearly scaled to [0, 1].
    """
    import numpy as np

    def nearest(t):
        return int(np.argmin(np.abs(wls - t)))

    rgb = np.stack([cube[:, :, nearest(w)] for w in (r, g, b)], axis=-1)
    missing = ~np.isfinite(rgb).all(axis=-1)      # masked pixels are black, never the colour of some other value

    for i in range(3):
        band = rgb[:, :, i]
        # Replace NaN/inf with median of valid pixels
        valid = band[np.isfinite(band)]
        fill = np.median(valid) if valid.size > 0 else 0
        band[~np.isfinite(band)] = fill
        # Clamp negatives
        band[band < 0] = 0

        if vmax is not None:
            band[:] = np.clip(band / vmax, 0, 1)
        elif stretch:
            p1, p99 = np.percentile(band, [1, 99])
            band[:] = np.clip((band - p1) / (p99 - p1 + 1e-10), 0, 1)

    # Gamma correction for perceptual rendering
    if gamma and gamma != 1.0:
        rgb = rgb ** (1.0 / gamma)

    rgb = rgb
    rgb[missing] = 0
    return rgb


def _nice_round(length_m):
    """Return a nice round scalebar length in meters."""
    from math import log10, floor
    exponent = floor(log10(length_m))
    fraction = length_m / (10 ** exponent)
    if fraction < 1.5:
        nice = 1
    elif fraction < 3.5:
        nice = 2
    elif fraction < 7.5:
        nice = 5
    else:
        nice = 10
    return nice * (10 ** exponent)


def add_scalebar(ax, lat, lon, loc='lower right'):
    """Add a simple scale bar in km to a lat/lon axes."""
    import numpy as np
    from matplotlib.patches import Rectangle

    lat_c = float(np.nanmean(lat))
    lon_range = float(np.nanmax(lon) - np.nanmin(lon))
    # Approx meters per degree longitude at this latitude
    m_per_deg = 111320 * np.cos(np.radians(lat_c))
    width_m = lon_range * m_per_deg
    bar_m = _nice_round(width_m * 0.2)  # ~20% of plot width
    bar_deg = bar_m / m_per_deg

    xlim = ax.get_xlim()
    ylim = ax.get_ylim()
    pad_x = (xlim[1] - xlim[0]) * 0.02
    pad_y = (ylim[1] - ylim[0]) * 0.02

    if 'right' in loc:
        bar_x = xlim[1] - pad_x - bar_deg
    else:
        bar_x = xlim[0] + pad_x
    if 'lower' in loc:
        bar_y = ylim[0] + pad_y
    else:
        bar_y = ylim[1] - pad_y - abs(ylim[1]-ylim[0])*0.015

    bar = Rectangle((bar_x, bar_y), bar_deg, abs(ylim[1]-ylim[0])*0.01,
                    facecolor='white', edgecolor='black', linewidth=1,
                    transform=ax.transData, zorder=10)
    ax.add_patch(bar)
    ax.text(bar_x + bar_deg/2, bar_y + abs(ylim[1]-ylim[0])*0.015,
            f"{bar_m/1000:.1f} km" if bar_m < 10000 else f"{bar_m/1000:.0f} km",
            ha='center', va='bottom', fontsize=8, color='white',
            bbox=dict(boxstyle='round,pad=0.2', facecolor='black', alpha=0.6),
            zorder=11)


def add_extent_labels(ax, lon, lat):
    """Add min/max lat/lon as text on the map."""
    import numpy as np
    xlim = ax.get_xlim()
    ylim = ax.get_ylim()
    pad_x = (xlim[1] - xlim[0]) * 0.01
    pad_y = (ylim[1] - ylim[0]) * 0.01
    lat_str = f"{np.nanmin(lat):.3f}°–{np.nanmax(lat):.3f}°N"
    lon_str = f"{np.nanmin(lon):.3f}°–{np.nanmax(lon):.3f}°E"
    ax.text(xlim[0] + pad_x, ylim[1] - pad_y,
            f"{lat_str}  |  {lon_str}",
            fontsize=7, color='white',
            bbox=dict(boxstyle='round,pad=0.3', facecolor='black', alpha=0.5),
            ha='left', va='top', zorder=10)


_GRIDS = {}


def _map_grid(lat, lon, size=900):
    """Nearest swath pixel of every cell of a regular longitude/latitude grid: (index, inside, extent)."""
    import numpy as np
    from scipy.spatial import cKDTree
    lat, lon = np.asarray(lat, float), np.asarray(lon, float)
    if np.nanmax(lon) - np.nanmin(lon) > 180:                       # across the date line
        lon = np.where(lon < 0, lon + 360, lon)
    key = (lat.shape, float(lat[0, 0]), float(lat[-1, -1]), float(lon[0, 0]), float(lon[-1, -1]))
    if key not in _GRIDS:
        if len(_GRIDS) > 3:
            _GRIDS.clear()
        west, east, south, north = np.nanmin(lon), np.nanmax(lon), np.nanmin(lat), np.nanmax(lat)
        scale = np.cos(np.radians((south + north) / 2))
        step = max((east - west) * scale, north - south) / size
        xs = np.arange(west, east, step / scale) + step / scale / 2
        ys = np.arange(south, north, step) + step / 2
        ok = np.isfinite(lat) & np.isfinite(lon)
        points = np.column_stack([lon[ok] * scale, lat[ok]])
        gx, gy = np.meshgrid(xs * scale, ys)
        # the largest distance between neighbouring swath pixels: cells farther away are outside the swath
        gap = max(np.nanpercentile(np.hypot(np.diff(lat, axis=a), np.diff(lon, axis=a) * scale), 99) for a in (0, 1))
        distance, index = cKDTree(points).query(np.column_stack([gx.ravel(), gy.ravel()]), distance_upper_bound=gap)
        inside = np.isfinite(distance)
        flat = np.flatnonzero(ok.ravel())
        index = np.where(inside, flat[np.minimum(index, len(flat) - 1)], 0)
        _GRIDS[key] = (index.reshape(gx.shape), inside.reshape(gx.shape), [xs[0], xs[-1], ys[0], ys[-1]], 1 / scale)
    return _GRIDS[key]


def geo_imshow(ax, arr, lat, lon, **kwargs):
    """imshow of a swath array in its true place: reprojected (nearest pixel) onto longitude and latitude.

    The swath itself is rotated and flipped against north, so its array must never be drawn between the smallest and
    largest longitude and latitude."""
    import numpy as np
    arr = np.asarray(arr)
    index, inside, extent, aspect = _map_grid(lat, lon)
    mapped = arr.reshape(-1, *arr.shape[2:])[index]
    if mapped.ndim == 3:                                            # RGB or RGBA: transparent outside
        mapped = mapped.astype(float) / (255 if np.issubdtype(arr.dtype, np.integer) else 1)
        alpha = mapped[..., 3] if mapped.shape[-1] == 4 else np.ones(inside.shape)
        mapped = np.dstack([np.clip(np.nan_to_num(mapped[..., :3]), 0, 1), np.where(inside, alpha, 0)])
    else:
        mapped = np.ma.masked_where(~inside, mapped)
    return ax.imshow(mapped, extent=extent, origin="lower", aspect=aspect, **kwargs)


def plot_map(ax, arr, lon, lat, title="", cmap="viridis", range_key=None):
    """Plot a georeferenced 2-D array with optional fixed color range."""
    import numpy as np

    rng = get_range(range_key) if range_key else None
    if rng is not None:
        vmin, vmax = rng
        arr = np.clip(arr, vmin, vmax)
    else:
        vmin, vmax = np.nanpercentile(arr, [1, 99])
    im = geo_imshow(ax, arr, lat, lon, cmap=cmap,
        vmin=vmin,
        vmax=vmax,
        interpolation="nearest",
    )
    ax.set_xlabel("Longitude")
    ax.set_ylabel("Latitude")
    ax.set_title(title)
    add_scalebar(ax, lat, lon)
    add_extent_labels(ax, lon, lat)
    return im
