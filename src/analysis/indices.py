"""Spectral indices analysis module (NDCI, FAI)."""

import gc
import numpy as np
import matplotlib.pyplot as plt

from reports.figures import savefig, add_scalebar, add_extent_labels


def analyze_indices(capture, outdir, ac_name="ocsmart"):
    print(f"\n{'='*50}\n  Spectral Indices — {ac_name.upper()}\n{'='*50}")
    cube, wls, lat, lon, ds, names = capture.load_spectral(
        f"*.L2A.RRS.{ac_name}.nc", "Rrs"
    )

    def band_idx(target):
        return int(np.argmin(np.abs(wls - target)))

    b_560 = cube[:, :, band_idx(560)]
    b_665 = cube[:, :, band_idx(665)]
    b_705 = cube[:, :, band_idx(705)]
    b_490 = cube[:, :, band_idx(490)]

    # NDCI
    with np.errstate(divide="ignore", invalid="ignore"):
        ndci = (b_705 - b_665) / (b_705 + b_665)
    # FAI proxy
    fai = b_705 - b_665 - (b_560 - b_665) * (705 - 665) / (560 - 665 + 1e-8)

    extent = [
        float(np.nanmin(lon)),
        float(np.nanmax(lon)),
        float(np.nanmin(lat)),
        float(np.nanmax(lat)),
    ]

    # NDCI map (individual)
    fig, ax = plt.subplots(figsize=(10, 8))
    im = ax.imshow(
        np.nan_to_num(ndci), extent=extent, origin="lower", cmap="RdYlGn", vmin=-0.3, vmax=0.6, interpolation="nearest"
    )
    ax.set_title("NDCI — Normalized Difference Chlorophyll Index")
    ax.set_xlabel("Longitude")
    ax.set_ylabel("Latitude")
    add_scalebar(ax, lat, lon)
    add_extent_labels(ax, lon, lat)
    fig.colorbar(im, ax=ax, label="NDCI", fraction=0.046)
    savefig(outdir / "ndci_map.png")

    # FAI map (individual)
    fig, ax = plt.subplots(figsize=(10, 8))
    im = ax.imshow(
        np.nan_to_num(fai), extent=extent, origin="lower", cmap="RdBu_r", vmin=-0.02, vmax=0.02, interpolation="nearest"
    )
    ax.set_title("FAI Proxy — Floating Algae Index")
    ax.set_xlabel("Longitude")
    ax.set_ylabel("Latitude")
    add_scalebar(ax, lat, lon)
    add_extent_labels(ax, lon, lat)
    fig.colorbar(im, ax=ax, label="FAI", fraction=0.046)
    savefig(outdir / "fai_map.png")

    ds.close()
    del cube
    gc.collect()
