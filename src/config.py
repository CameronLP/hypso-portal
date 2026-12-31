"""Central configuration for HYPSO-2 analysis."""

# ── Figure export ──────────────────────────────────────────────────────────

FIGURE_DPI = 300
OUTPUT_SUBDIRS = {
    "spectral": "spectral_analysis",
    "bgc": "bgc_products",
    "iop": "iop_products",
    "landvi": "landvi_products",
    "comparison": "comparison",
    "masks": "masks",
    "indices": "indices",
    "aux_products": "aux_products",
    "reports": "reports",
}

# ── RGB wavelength combinations ─────────────────────────────────────────────

RGB_COMBOS = [
    (640, 560, 480, "Natural"),
    (560, 490, 430, "Coastal"),
    (700, 600, 500, "Red-edge"),
]

# ── Spectral indices ────────────────────────────────────────────────────────

INDEX_CONFIG = {
    "NDCI": {
        "bands": (665, 705),
        "formula": "(b705 - b665) / (b705 + b665)",
        "vmin": -0.3,
        "vmax": 0.6,
        "cmap": "RdYlGn",
        "description": "Normalized Difference Chlorophyll Index — positive values indicate higher chlorophyll",
    },
    "FAI": {
        "bands": (560, 665, 705),
        "vmin": -0.02,
        "vmax": 0.02,
        "cmap": "RdBu_r",
        "description": "Floating Algae Index proxy — highlights floating algae or cyanobacterial blooms",
    },
}

# ── Colormap ranges ─────────────────────────────────────────────────────────

DEFAULT_COLORBAR_RANGES = {
    # BGC
    "chlor_a_yoc": (0, 10),
    "tsm_yoc": (0, 5),
    # AOD
    "aot_867": (0, 0.5),
    "aot_560": (0, 0.5),
    # Indices
    "ndci": (-0.3, 0.6),
    "fai": (-0.02, 0.02),
    # IOP groups (base names)
    "adg": (0, 0.5),
    "aph": (0, 0.05),
    "bbp": (0, 0.02),
}

# ── Matplotlib style overrides ─────────────────────────────────────────────

MATPLOTLIB_RC = {
    "figure.facecolor": "#1e1e1e",
    "axes.facecolor": "#1e1e1e",
    "axes.edgecolor": "#444444",
    "axes.labelcolor": "#cccccc",
    "text.color": "#eeeeee",
    "xtick.color": "#888888",
    "ytick.color": "#888888",
    "grid.color": "#333333",
    "grid.alpha": 0.3,
    "axes.grid": True,
    "figure.titlesize": 16,
    "axes.titlesize": 14,
    "axes.labelsize": 12,
    "xtick.labelsize": 10,
    "ytick.labelsize": 10,
    "legend.fontsize": 10,
}
