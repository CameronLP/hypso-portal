"""Auxiliary (AUX) product analysis — geometry, flags, transmittance maps."""

import gc
import numpy as np
import matplotlib.pyplot as plt

from reports.figures import savefig, add_scalebar, add_extent_labels


def analyze_aux(capture, outdir, ac_name="ocsmart"):
    print(f"\n{'='*50}\n  AUX Products — {ac_name.upper()}\n{'='*50}")
    import xarray as xr
    ds = xr.open_dataset(capture._find(f"*.L2A.AUX.{ac_name}.nc"), decode_times=False)
    
    lat = np.array(ds["latitude"])
    lon = np.array(ds["longitude"])
    
    extent = [
        float(np.nanmin(lon)),
        float(np.nanmax(lon)),
        float(np.nanmin(lat)),
        float(np.nanmax(lat)),
    ]
    
    def _map_var(var_name, title, label, cmap="viridis", vmin=None, vmax=None):
        if var_name not in ds.variables:
            return False
        arr = np.array(ds[var_name])
        fig, ax = plt.subplots(figsize=(10, 6))
        im = ax.imshow(
            np.nan_to_num(arr, nan=0),
            extent=extent,
            origin="lower",
            cmap=cmap,
            interpolation="nearest",
            vmin=vmin,
            vmax=vmax,
        )
        ax.set_title(title)
        ax.set_xlabel("Longitude")
        ax.set_ylabel("Latitude")
        add_scalebar(ax, lat, lon)
        add_extent_labels(ax, lon, lat)
        fig.colorbar(im, ax=ax, label=label, fraction=0.046)
        savefig(outdir / f"{var_name}_map.png")
        return True
    
    generated = []
    for vname, title, label, cmap in [
        ("solar_zenith", "Solar Zenith Angle", "Zenith (°)", "plasma"),
        ("sensor_zenith", "Sensor Zenith Angle", "Zenith (°)", "plasma"),
        ("relative_azimuth", "Relative Azimuth", "Azimuth (°)", "viridis"),
        ("solar_azimuth", "Solar Azimuth", "Azimuth (°)", "twilight"),
        ("sensor_azimuth", "Sensor Azimuth", "Azimuth (°)", "twilight"),
    ]:
        if _map_var(vname, title, label, cmap):
            generated.append(vname)
    
    # Pixel flags
    if "pixel_flags" in ds.variables:
        flags = np.array(ds["pixel_flags"])
        fig, ax = plt.subplots(figsize=(10, 6))
        im = ax.imshow(
            flags,
            extent=extent,
            origin="lower",
            cmap="tab10",
            interpolation="nearest",
        )
        ax.set_title("Pixel Flags")
        ax.set_xlabel("Longitude")
        ax.set_ylabel("Latitude")
        add_scalebar(ax, lat, lon)
        add_extent_labels(ax, lon, lat)
        unique = np.unique(flags[flags != 0])
        if len(unique) <= 10:
            fig.colorbar(im, ax=ax, label="Flag value", fraction=0.046, ticks=unique)
        else:
            fig.colorbar(im, ax=ax, label="Flag value", fraction=0.046)
        savefig(outdir / "pixel_flags_map.png")
        generated.append("pixel_flags")
    
    ds.close()
    gc.collect()
    
    if generated:
        print(f"  Generated: {', '.join(generated)}")
    else:
        print("  No AUX variables found")
    return generated
