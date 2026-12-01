"""Mask analysis module — land, cloud, quality flag detection & visualization."""

import gc
import numpy as np
import matplotlib.pyplot as plt

from reports.figures import savefig, make_rgb, add_scalebar, add_extent_labels, geo_imshow
from reports.interactive import spectrum_chart


NAMES = ("saturated", "land", "cloud", "corrupted")


def get_masks(pixel_flags, flag_masks=(1, 2, 4, 8), flag_meanings="saturated land cloud corrupted"):
    """Masks by name; the bits are those that the file itself states (flag_masks, flag_meanings)."""
    bits = dict(zip(str(flag_meanings).split(), np.atleast_1d(flag_masks)))
    masks = {name: (pixel_flags & int(bits.get(name, 0))) != 0 for name in NAMES}

    # Any pixel with flags set is "flagged"
    masks["flagged"] = pixel_flags != 0
    # Clear pixels = value 0 = good water
    masks["clear_water"] = pixel_flags == 0
    # Valid = neither cloud, saturated nor corrupted
    masks["valid"] = ~masks["cloud"] & ~masks["saturated"] & ~masks["corrupted"]
    
    return masks

def summarize_masks(masks, pixel_flags):
    """Generate summary statistics."""
    total = pixel_flags.size
    summary = {
        "total_pixels": int(total),
        "clear_water_pixels": int(np.sum(masks["clear_water"])),
        "clear_water_percent": 100.0 * np.sum(masks["clear_water"]) / total,
        "flagged_pixels": int(np.sum(masks["flagged"])),
        "flagged_percent": 100.0 * np.sum(masks["flagged"]) / total,
        "valid_pixels": int(np.sum(masks["valid"])),
        "valid_percent": 100.0 * np.sum(masks["valid"]) / total,
        "land_pixels": int(np.sum(masks["land"])),
        "land_percent": 100.0 * np.sum(masks["land"]) / total,
        "cloud_pixels": int(np.sum(masks["cloud"])),
        "cloud_percent": 100.0 * np.sum(masks["cloud"]) / total,
        **{f"{n}_pixels": int(np.sum(masks[n])) for n in ("saturated", "corrupted")},
        **{f"{n}_percent": 100.0 * np.sum(masks[n]) / total for n in ("saturated", "corrupted")},
    }
    return summary


def analyze_masks(capture, outdir):
    """Run mask analysis on L2A RRS product and generate figures."""
    print(f"\n{'='*50}\n  Mask Analysis\n{'='*50}")

    # Attempt to load pixel_flags from L2A dataset
    try:
        cube, wls, lat, lon, ds, var_names = capture.load_spectral(
            "*.L2A.RRS.ocsmart.nc", "Rrs"
        )
    except FileNotFoundError:
        print("  No L2A RRS product found; skipping mask analysis")
        return None

    if "pixel_flags" not in ds.variables:
        print("  No pixel_flags variable found; skipping mask analysis")
        ds.close()
        del cube
        gc.collect()
        return None

    pixel_flags = np.array(ds["pixel_flags"]).astype(np.uint32)
    print(f"  Pixel flags shape: {pixel_flags.shape}")

    stated = ds["pixel_flags"].attrs
    masks = get_masks(pixel_flags, stated.get("flag_masks", (1, 2, 4, 8)), stated.get("flag_meanings", "saturated land cloud corrupted"))
    summary = summarize_masks(masks, pixel_flags)
    print(f"  Clear water: {summary['clear_water_percent']:.1f}% | "
          f"Land: {summary['land_percent']:.1f}% | "
          f"Cloud: {summary['cloud_percent']:.1f}% | "
          f"Cloud shadow: {summary['saturated_percent']:.1f}%")

    # RGB composite
    rgb = make_rgb(cube, wls, 640, 560, 480)

    # 1. Natural RGB (individual)
    fig, ax = plt.subplots(figsize=(10, 8))
    geo_imshow(ax, rgb, lat, lon, interpolation="nearest")
    ax.set_title("Natural RGB (L2A RRS)")
    ax.set_xlabel("Longitude")
    ax.set_ylabel("Latitude")
    add_scalebar(ax, lat, lon)
    add_extent_labels(ax, lon, lat)
    savefig(outdir / "mask_rgb.png")

    # 2. RGB with mask overlay (individual)
    fig, ax = plt.subplots(figsize=(10, 8))
    geo_imshow(ax, rgb, lat, lon, interpolation="nearest")
    h, w = pixel_flags.shape
    overlay = np.zeros((h, w, 4))  # RGBA
    overlay[masks["cloud"]] = [1, 1, 1, 0.5]
    overlay[masks["saturated"]] = [1, 0.2, 0.2, 0.5]
    overlay[masks["corrupted"]] = [1, 0, 1, 0.6]
    overlay[masks["land"]] = [0.6, 0.4, 0.2, 0.4]
    geo_imshow(ax, overlay, lat, lon, interpolation="nearest")
    ax.set_title("Cloud (white), land (brown), saturated (red), corrupted (magenta)")
    ax.set_xlabel("Longitude")
    ax.set_ylabel("Latitude")
    add_scalebar(ax, lat, lon)
    add_extent_labels(ax, lon, lat)
    savefig(outdir / "mask_overlay.png")

    # 3. Individual mask maps (NO subplots)
    mask_names = ["cloud", "land", "saturated", "corrupted"]
    for name in mask_names:
        if np.any(masks[name]):
            fig, ax = plt.subplots(figsize=(10, 8))
            geo_imshow(ax, masks[name], lat, lon, cmap="RdYlGn_r", interpolation="nearest")
            ax.set_title(f"{name.replace('_', ' ').title()} Mask")
            ax.set_xlabel("Longitude")
            ax.set_ylabel("Latitude")
            add_scalebar(ax, lat, lon)
            add_extent_labels(ax, lon, lat)
            savefig(outdir / f"{name}_mask.png")

    # 4. Mean spectrum by surface type (single panel, already fine)
    clear_water = masks["clear_water"]
    if np.any(clear_water):
        print(f"  Computing masked spectra")
        fig, ax = plt.subplots(figsize=(10, 5))
        
        water_spectra = cube[clear_water, :]
        water_mean = np.nanmean(water_spectra, axis=0)
        ax.plot(wls, water_mean, lw=1.5, color="#4fc3f7", label="Clear water")
        
        all_valid = masks["valid"]
        all_mean = np.nanmean(cube[all_valid, :], axis=0)
        ax.plot(wls, all_mean, lw=1.2, color="#888", alpha=0.5, label="All valid")
        
        if np.any(masks["land"]):
            land_spectra = cube[masks["land"], :]
            land_mean = np.nanmean(land_spectra, axis=0)
            ax.plot(wls, land_mean, lw=1.2, color="#cc8844", alpha=0.7, label="Land only")
        
        ax.set_xlabel("Wavelength (nm)")
        ax.set_ylabel("Rrs (sr⁻¹)")
        ax.set_title("Mean Spectrum by Surface Type")
        ax.legend(loc="upper right")
        ax.grid(True, alpha=0.3)
        savefig(outdir / "mask_spectra.png")

        # Interactive chart
        traces = [{"name": "Clear water", "y": water_mean, "color": "#4fc3f7", "width": 2}]
        traces.append({"name": "All valid", "y": all_mean, "color": "#888888", "width": 1.2})
        if np.any(masks["land"]):
            traces.append({"name": "Land only", "y": land_mean, "color": "#cc8844", "width": 1.2})
        chart_html = spectrum_chart(
            wls, traces,
            title="Mean Spectrum by Surface Type",
            x_label="Wavelength (nm)",
            y_label="Rrs (sr⁻¹)",
            height=420,
        )
        (outdir / "mask_spectra_chart.html").write_text(chart_html)
        print(f"  Saved: {outdir / 'mask_spectra_chart.html'}")

    # Export mask summary CSV
    csv_path = outdir / "mask_summary.csv"
    with open(csv_path, "w", newline="") as fh:
        import csv
        writer = csv.writer(fh)
        writer.writerow(["mask_type", "pixel_count", "percent"])
        for key in ["clear_water", "flagged", "valid", "land", "cloud", "saturated", "corrupted"]:
            writer.writerow([key, summary[f"{key}_pixels"], f"{summary[f'{key}_percent']:.2f}"])
    print(f"  Saved: {csv_path}")

    # 5. Scene coverage pie chart (single panel, already fine)
    clear = masks["clear_water"]
    cloud_only = masks["cloud"] & ~masks["land"] & ~masks["saturated"]
    land_only = masks["land"] & ~masks["cloud"] & ~masks["saturated"] & ~masks["corrupted"]
    saturated_only = masks["saturated"] & ~masks["land"] & ~masks["cloud"]
    mixed = masks["flagged"] & ~cloud_only & ~land_only & ~saturated_only
    
    labels = []
    sizes = []
    colors_map = {
        "Clear Water": "#4fc3f7",
        "Cloud": "#eeeeee",
        "Land": "#cc8844",
        "Cloud Shadow": "#999999",
        "Mixed Flags": "#bd93f9",
    }
    categories = [
        ("Clear Water", clear),
        ("Cloud", cloud_only),
        ("Land", land_only),
        ("Cloud Shadow", saturated_only),
        ("Mixed Flags", mixed),
    ]
    for label, mask in categories:
        count = int(np.sum(mask))
        if count > 0:
            labels.append(label)
            sizes.append(count)
    if len(labels) > 1:
        fig, ax = plt.subplots(figsize=(8, 8))
        colors = [colors_map.get(l, "#777") for l in labels]
        ax.pie(sizes, labels=labels, colors=colors,
               autopct='%1.1f%%', startangle=90, textprops={'fontsize': 10})
        ax.set_title("Scene Pixel Classification")
        savefig(outdir / "mask_pie.png")

    ds.close()
    del cube
    gc.collect()
    return summary
