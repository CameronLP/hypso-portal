#!/usr/bin/env python3
"""
Hypso-2 Simple Explorer
-----------------------
Minimal Qt6 GUI for HYPSO2_HSI captures.

Design:
  • Two-panel: image (left) + plot (right)
  • Plot panel auto-switches: spectrum on pixel click, map on variable select
  • IOP variables: group + wavelength spinner (e.g. "adg @ 560 nm")
  • No background threads — modal progress dialog for loading
  • On-demand rendering — nothing pre-computed

Usage:
    python hypso2_gui.py [path_to_zip]
"""

import argparse
import gc
import json
import sys
import tempfile
import warnings
from pathlib import Path
from zipfile import ZipFile

import matplotlib
matplotlib.use("qtagg")
from matplotlib.backends.backend_qtagg import FigureCanvasQTAgg as FigureCanvas
from matplotlib.backends.backend_qtagg import NavigationToolbar2QT as NavigationToolbar
from matplotlib.figure import Figure
import numpy as np
import xarray as xr

from PyQt6.QtCore import Qt
from PyQt6.QtWidgets import (
    QApplication, QMainWindow, QWidget, QVBoxLayout, QHBoxLayout,
    QLabel, QComboBox, QPushButton, QFileDialog, QSplitter,
    QGroupBox, QGridLayout, QSpinBox, QCheckBox,
    QStatusBar, QMessageBox, QProgressDialog, QSizePolicy, QFrame,
    QStackedWidget
)
from PyQt6.QtGui import QAction

warnings.filterwarnings("ignore", category=FutureWarning)


# ---------------------------------------------------------------------------
# Product config
# ---------------------------------------------------------------------------

SPECTRAL_CFG = {
    "L1C (rhot)":      {"glob": "*.L1C.nc",            "prefix": "rhot", "ylabel": "rhot"},
    "L2A RRS (Rrs)":   {"glob": "*.L2A.RRS.ocsmart.nc",  "prefix": "Rrs",  "ylabel": "Rrs (sr⁻¹)"},
    "L2A RHOS (rhos)": {"glob": "*.L2A.RHOS.machi.nc",   "prefix": "rhos", "ylabel": "RHOS"},
}

BGC_CFG = {
    "L2B BGC": {"glob": "*.L2B.BGC.ocsmart.nc"},
    "L2B IOP": {"glob": "*.L2B.IOP.ocsmart.nc"},
}


def _wl(ds, name):
    return float(getattr(ds[name], "wavelength", getattr(ds[name], "radiation_wavelength", 0.0)))


def _sort_vars(ds, prefix):
    names = [v for v in ds.variables if v.startswith(f"{prefix}_")]
    return sorted(names, key=lambda n: _wl(ds, n))


def _band_wavelengths(ds, prefix):
    """Return {var_name: wavelength_nm} for a prefix."""
    names = [v for v in ds.variables if v.startswith(f"{prefix}_")]
    return {n: _wl(ds, n) for n in names}


# ---------------------------------------------------------------------------
# Data engine  (only active product in memory)
# ---------------------------------------------------------------------------

class DataEngine:
    def __init__(self, zip_path: Path):
        self.folder = self._extract(Path(zip_path))
        self.meta = self._load_meta()
        # active state
        self._spectral_name: str | None = None
        self._spectral_ds: xr.Dataset | None = None
        self._spectral_vars: list = []
        self._spectral_wls: np.ndarray | None = None
        self._cube: np.ndarray | None = None
        self._lat: np.ndarray | None = None
        self._lon: np.ndarray | None = None
        # bgc state
        self._bgc_name: str | None = None
        self._bgc_ds: xr.Dataset | None = None
        self._bgc_groups: dict = {}       # group -> {wl: var_name}
        self._bgc_lat: np.ndarray | None = None
        self._bgc_lon: np.ndarray | None = None

    def _extract(self, zip_path: Path) -> Path:
        extract_to = zip_path.parent / zip_path.stem
        if not extract_to.exists():
            with ZipFile(zip_path, "r") as zf:
                zf.extractall(path=zip_path.parent)
        return extract_to

    def _find(self, pat: str) -> Path:
        m = list(self.folder.rglob(pat))
        if not m:
            raise FileNotFoundError(f"No file matching '{pat}'")
        return m[0]

    def _load_meta(self) -> dict:
        with open(self._find("*-meta.json")) as fh:
            return json.load(fh)

    # ---- spectral ----
    def open_spectral(self, name: str):
        if self._spectral_name == name:
            return
        self._close_spectral()
        cfg = SPECTRAL_CFG[name]
        self._spectral_ds = xr.open_dataset(self._find(cfg["glob"]), decode_times=False)
        self._spectral_name = name
        self._spectral_vars = _sort_vars(self._spectral_ds, cfg["prefix"])
        self._spectral_wls = np.array([_wl(self._spectral_ds, v) for v in self._spectral_vars])

    def _close_spectral(self):
        if self._spectral_ds is not None:
            self._spectral_ds.close()
        self._spectral_ds = None
        self._spectral_name = None
        self._spectral_vars = []
        self._spectral_wls = None
        self._cube = None
        self._lat = self._lon = None
        gc.collect()

    def _ensure_cube(self):
        if self._cube is None and self._spectral_ds is not None:
            self._cube = np.stack([np.array(self._spectral_ds[v])
                                   for v in self._spectral_vars], axis=-1).astype(np.float32)

    def _ensure_geo(self):
        if self._lat is None and self._spectral_ds is not None:
            self._lat = np.array(self._spectral_ds["latitude"])
            self._lon = np.array(self._spectral_ds["longitude"])

    def get_rgb(self, r_wl: float, g_wl: float, b_wl: float, stretch=True) -> np.ndarray:
        self._ensure_cube()
        wls = self._spectral_wls
        def nearest(t):
            return int(np.argmin(np.abs(wls - t)))
        rgb = np.stack([self._cube[:, :, nearest(w)] for w in (r_wl, g_wl, b_wl)], axis=-1)
        if stretch:
            lo, hi = np.nanpercentile(rgb, [2, 98])
            rgb = np.clip((rgb - lo) / (hi - lo + 1e-8), 0, 1)
        return np.nan_to_num(rgb)

    def get_pixel(self, line: int, sample: int) -> tuple:
        """Returns (spectrum, wavelengths, lat, lon)."""
        self._ensure_cube()
        self._ensure_geo()
        return (self._cube[line, sample, :], self._spectral_wls,
                self._lat[line, sample], self._lon[line, sample])

    # ---- bgc / iop ----
    def open_bgc(self, name: str):
        if self._bgc_name == name:
            return
        self._close_bgc()
        self._bgc_ds = xr.open_dataset(self._find(BGC_CFG[name]["glob"]), decode_times=False)
        self._bgc_name = name
        skip = {"sensor_zenith", "sensor_azimuth", "solar_zenith", "solar_azimuth",
                "relative_azimuth", "pixel_flags", "ocsmart_l2_flags", "crs_wgs84",
                "latitude", "longitude"}
        names = [v for v in self._bgc_ds.variables if v not in skip and self._bgc_ds[v].ndim == 2]
        groups = {}
        if name == "L2B IOP":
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
        else:
            # BGC: each var is its own group (no wavelength)
            for n in names:
                groups[n] = {0.0: n}
        self._bgc_groups = groups
        self._bgc_lat = np.array(self._bgc_ds["latitude"])
        self._bgc_lon = np.array(self._bgc_ds["longitude"])

    def _close_bgc(self):
        if self._bgc_ds is not None:
            self._bgc_ds.close()
        self._bgc_ds = None
        self._bgc_name = None
        self._bgc_groups = {}
        self._bgc_lat = self._bgc_lon = None
        gc.collect()

    def bgc_group_names(self) -> list:
        return sorted(self._bgc_groups.keys())

    def bgc_wavelengths(self, group: str) -> list:
        return sorted(self._bgc_groups.get(group, {}).keys())

    def get_bgc_map(self, group: str, wl: float) -> tuple:
        """Returns (2D_array, lat, lon)."""
        var = self._bgc_groups[group][wl]
        arr = np.array(self._bgc_ds[var])
        return arr, self._bgc_lat, self._bgc_lon


# ---------------------------------------------------------------------------
# Main window
# ---------------------------------------------------------------------------

class HypsoMain(QMainWindow):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("HYPSO-2 Explorer")
        self.resize(1600, 900)
        self.data: DataEngine | None = None
        self._last_spec = self._last_wls = None
        self._last_pixel = (0, 0)

        self._build_ui()
        self._build_menu()

    def _build_ui(self):
        cw = QWidget(); self.setCentralWidget(cw)
        vl = QVBoxLayout(cw)
        vl.setContentsMargins(4, 4, 4, 4); vl.setSpacing(4)

        # ---- toolbar ----
        tb = QHBoxLayout()
        self.prod_combo = QComboBox()
        self.prod_combo.addItems(list(SPECTRAL_CFG.keys()))
        self.prod_combo.currentTextChanged.connect(self._on_product_change)

        self.r_spin = QSpinBox(); self.g_spin = QSpinBox(); self.b_spin = QSpinBox()
        for s, v in ((self.r_spin, 640), (self.g_spin, 560), (self.b_spin, 480)):
            s.setRange(350, 800); s.setSingleStep(5); s.setValue(v)
            s.setFixedWidth(70)

        apply_btn = QPushButton("Apply RGB")
        apply_btn.clicked.connect(self._render_rgb)
        apply_btn.setFixedWidth(90)

        tb.addWidget(QLabel("Product:"))
        tb.addWidget(self.prod_combo)
        tb.addSpacing(20)
        tb.addWidget(QLabel("R:")); tb.addWidget(self.r_spin)
        tb.addWidget(QLabel("G:")); tb.addWidget(self.g_spin)
        tb.addWidget(QLabel("B:")); tb.addWidget(self.b_spin)
        tb.addWidget(apply_btn)
        tb.addStretch(1)
        vl.addLayout(tb)

        # ---- main splitter ----
        splitter = QSplitter(Qt.Orientation.Horizontal)

        # -- image panel --
        img_frame = QFrame()
        img_l = QVBoxLayout(img_frame); img_l.setContentsMargins(0, 0, 0, 0)
        self.img_canvas = FigureCanvas(Figure(figsize=(7, 6), tight_layout=True))
        self.img_toolbar = NavigationToolbar(self.img_canvas, self)
        self.img_canvas.mpl_connect("button_press_event", self._on_img_click)
        img_l.addWidget(self.img_toolbar)
        img_l.addWidget(self.img_canvas, stretch=1)
        splitter.addWidget(img_frame)

        # -- plot panel (stacked: spectrum | map) --
        self.plot_stack = QStackedWidget()

        # page 0: spectrum
        spec_w = QWidget(); sl = QVBoxLayout(spec_w); sl.setContentsMargins(0, 0, 0, 0)
        self.spec_canvas = FigureCanvas(Figure(figsize=(5, 3.5), tight_layout=True))
        self.spec_toolbar = NavigationToolbar(self.spec_canvas, self)
        sl.addWidget(self.spec_toolbar)
        sl.addWidget(self.spec_canvas, stretch=1)
        info_h = QHBoxLayout()
        self.spec_info = QLabel("Click a pixel on the image")
        info_h.addWidget(self.spec_info)
        exp_btn = QPushButton("Export CSV")
        exp_btn.clicked.connect(self._export_spec)
        info_h.addWidget(exp_btn)
        sl.addLayout(info_h)
        self.plot_stack.addWidget(spec_w)

        # page 1: map
        map_w = QWidget(); ml = QVBoxLayout(map_w); ml.setContentsMargins(0, 0, 0, 0)
        self.map_canvas = FigureCanvas(Figure(figsize=(5, 4), tight_layout=True))
        self.map_toolbar = NavigationToolbar(self.map_canvas, self)
        ml.addWidget(self.map_toolbar)
        ml.addWidget(self.map_canvas, stretch=1)
        self.plot_stack.addWidget(map_w)

        splitter.addWidget(self.plot_stack)
        splitter.setSizes([900, 700])
        vl.addWidget(splitter, stretch=1)

        # ---- bottom controls ----
        bot = QHBoxLayout()

        # BGC
        bgc_box = QGroupBox("L2B BGC")
        bgc_l = QHBoxLayout(bgc_box)
        self.bgc_combo = QComboBox()
        self.bgc_combo.currentTextChanged.connect(self._render_bgc)
        bgc_l.addWidget(QLabel("Var:"))
        bgc_l.addWidget(self.bgc_combo, stretch=1)
        bot.addWidget(bgc_box)

        # IOP group + wavelength
        iop_box = QGroupBox("L2B IOP")
        iop_l = QHBoxLayout(iop_box)
        self.iop_group = QComboBox()
        self.iop_group.currentTextChanged.connect(self._on_iop_group_change)
        self.iop_wl = QSpinBox()
        self.iop_wl.setRange(350, 800); self.iop_wl.setSingleStep(5); self.iop_wl.setValue(560)
        self.iop_wl.valueChanged.connect(self._render_iop)
        iop_l.addWidget(QLabel("Group:"))
        iop_l.addWidget(self.iop_group)
        iop_l.addWidget(QLabel("@"))
        iop_l.addWidget(self.iop_wl)
        iop_l.addWidget(QLabel("nm"))
        bot.addWidget(iop_box)

        bot.addStretch(1)
        vl.addLayout(bot)

        # status
        self.status = QStatusBar(); self.setStatusBar(self.status)
        self.status.showMessage("File → Open ZIP to begin")

    def _build_menu(self):
        fm = self.menuBar().addMenu("&File")
        oa = QAction("&Open ZIP…", self); oa.setShortcut("Ctrl+O")
        oa.triggered.connect(self._open_file); fm.addAction(oa)
        fm.addSeparator()
        qa = QAction("&Quit", self); qa.triggered.connect(self.close); fm.addAction(qa)

    # ---- helpers ----
    def log(self, msg):
        self.status.showMessage(msg, 8000)

    def _with_progress(self, label: str, fn):
        """Run fn() with a modal progress dialog."""
        dlg = QProgressDialog(label, "Cancel", 0, 100, self)
        dlg.setWindowModality(Qt.WindowModality.WindowModal)
        dlg.setAutoClose(True)
        dlg.setValue(10)
        QApplication.processEvents()
        try:
            fn()
            dlg.setValue(100)
        except Exception as e:
            dlg.close()
            QMessageBox.critical(self, "Error", str(e))
            raise

    # ---- file / load ----
    def _open_file(self):
        path, _ = QFileDialog.getOpenFileName(self, "Open ZIP", str(Path.home()), "ZIP files (*.zip)")
        if not path:
            return
        self.log(f"Loading {Path(path).name} …")
        try:
            self.data = DataEngine(Path(path))
            self.log(f"Target: {self.data.meta.get('target_latitude')}°N, "
                     f"{self.data.meta.get('target_longitude')}°E  |  "
                     f"Cloud: {self.data.meta.get('cloud_pixels_percentage', '?')}%")
            self._load_all()
        except Exception as e:
            QMessageBox.critical(self, "Error", str(e))

    def _load_all(self):
        # load spectral product
        name = self.prod_combo.currentText()
        self._with_progress(f"Loading {name} …", lambda: self.data.open_spectral(name))
        self._render_rgb()
        # load bgc
        self._with_progress("Loading L2B BGC …", lambda: self.data.open_bgc("L2B BGC"))
        names = self.data.bgc_group_names()
        self.bgc_combo.addItems(names)
        self._render_bgc()
        # load iop
        self._with_progress("Loading L2B IOP …", lambda: self.data.open_bgc("L2B IOP"))
        self.iop_group.addItems(self.data.bgc_group_names())
        self._on_iop_group_change()
        self.log("Ready.")

    # ---- image / rgb ----
    def _on_product_change(self, name):
        if self.data is None:
            return
        self.data.open_spectral(name)
        self._render_rgb()

    def _render_rgb(self):
        if self.data is None:
            return
        data = self.data
        r, g, b = self.r_spin.value(), self.g_spin.value(), self.b_spin.value()
        rgb = data.get_rgb(r, g, b, stretch=True)
        ax = self.img_canvas.figure.axes[0] if self.img_canvas.figure.axes else self.img_canvas.figure.add_subplot(111)
        ax.clear()
        ax.imshow(rgb, interpolation="nearest")
        ax.set_title(f"{data._spectral_name}  RGB({r}, {g}, {b})")
        ax.axis("off")
        self.img_canvas.draw()
        self.log(f"RGB({r}, {g}, {b})")

    def _on_img_click(self, event):
        if self.data is None or event.xdata is None or event.ydata is None:
            return
        line, sample = int(round(event.ydata)), int(round(event.xdata))
        h, w = self.data._cube.shape[:2]
        if not (0 <= line < h and 0 <= sample < w):
            return
        spec, wls, lat, lon = self.data.get_pixel(line, sample)
        self._last_spec, self._last_wls, self._last_pixel = spec, wls, (line, sample)

        # switch to spectrum page
        self.plot_stack.setCurrentIndex(0)
        ax = self.spec_canvas.figure.axes[0] if self.spec_canvas.figure.axes else self.spec_canvas.figure.add_subplot(111)
        ax.clear()
        ax.plot(wls, spec, lw=1.5, marker="o", markersize=2, color="#4fc3f7")
        ax.set_xlabel("Wavelength (nm)")
        ax.set_ylabel(SPECTRAL_CFG[self.data._spectral_name]["ylabel"])
        ax.set_title(f"Spectrum @ [{line}, {sample}]")
        ax.set_xlim(wls.min(), wls.max())
        ax.grid(True, alpha=0.3)
        self.spec_canvas.draw()

        self.spec_info.setText(f"[{line},{sample}]  lat={lat:.4f}°  lon={lon:.4f}°")
        self.log(f"Pixel [{line}, {sample}] → spectrum")

    # ---- bgc / iop ----
    def _render_bgc(self):
        if self.data is None or self.data._bgc_name != "L2B BGC":
            return
        name = self.bgc_combo.currentText()
        if not name:
            return
        self.plot_stack.setCurrentIndex(1)
        ax = self.map_canvas.figure.axes[0] if self.map_canvas.figure.axes else self.map_canvas.figure.add_subplot(111)
        ax.clear()
        arr, lat, lon = self.data.get_bgc_map(name, list(self.data._bgc_groups[name].keys())[0])
        extent = [float(np.nanmin(lon)), float(np.nanmax(lon)),
                  float(np.nanmin(lat)), float(np.nanmax(lat))]
        vmin, vmax = np.nanpercentile(arr, [1, 99])
        im = ax.imshow(arr, extent=extent, origin="lower", cmap="YlGnBu",
                       vmin=vmin, vmax=vmax, interpolation="nearest")
        ax.set_xlabel("Longitude")
        ax.set_ylabel("Latitude")
        ax.set_title(name)
        self.map_canvas.figure.colorbar(im, ax=ax, label=name)
        self.map_canvas.draw()
        self.log(f"Map: {name}")

    def _on_iop_group_change(self):
        if self.data is None or self.data._bgc_name != "L2B IOP":
            return
        group = self.iop_group.currentText()
        if not group:
            return
        wls = self.data.bgc_wavelengths(group)
        self.iop_wl.blockSignals(True)
        self.iop_wl.setRange(int(wls[0]), int(wls[-1]))
        self.iop_wl.setSingleStep(int(round(wls[1] - wls[0])) if len(wls) > 1 else 5)
        self.iop_wl.setValue(int(wls[len(wls)//2]))
        self.iop_wl.blockSignals(False)
        self._render_iop()

    def _render_iop(self):
        if self.data is None or self.data._bgc_name != "L2B IOP":
            return
        group = self.iop_group.currentText()
        wl_target = self.iop_wl.value()
        wls = self.data.bgc_wavelengths(group)
        # find nearest
        wl_actual = min(wls, key=lambda w: abs(w - wl_target))
        self.plot_stack.setCurrentIndex(1)
        ax = self.map_canvas.figure.axes[0] if self.map_canvas.figure.axes else self.map_canvas.figure.add_subplot(111)
        ax.clear()
        arr, lat, lon = self.data.get_bgc_map(group, wl_actual)
        extent = [float(np.nanmin(lon)), float(np.nanmax(lon)),
                  float(np.nanmin(lat)), float(np.nanmax(lat))]
        vmin, vmax = np.nanpercentile(arr, [1, 99])
        im = ax.imshow(arr, extent=extent, origin="lower", cmap="viridis",
                       vmin=vmin, vmax=vmax, interpolation="nearest")
        ax.set_xlabel("Longitude")
        ax.set_ylabel("Latitude")
        ax.set_title(f"{group} @ {wl_actual:.1f} nm")
        self.map_canvas.figure.colorbar(im, ax=ax, label=group)
        self.map_canvas.draw()
        self.log(f"Map: {group} @ {wl_actual:.1f} nm")

    # ---- export ----
    def _export_spec(self):
        if self._last_spec is None:
            QMessageBox.information(self, "Export", "No spectrum selected.")
            return
        path, _ = QFileDialog.getSaveFileName(self, "Export",
            f"spectrum_{self._last_pixel[0]}_{self._last_pixel[1]}.csv", "CSV (*.csv)")
        if not path:
            return
        import csv
        with open(path, "w", newline="") as fh:
            w = csv.writer(fh); w.writerow(["wavelength_nm", "value"])
            for wl, v in zip(self._last_wls, self._last_spec):
                w.writerow([wl, v])
        self.log(f"Exported {path}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("zip", nargs="?", default=None)
    args = parser.parse_args()

    app = QApplication(sys.argv)
    app.setApplicationName("HYPSO-2 Explorer")
    app.setStyle("Fusion")
    win = HypsoMain()
    win.show()

    if args.zip:
        win.data = DataEngine(Path(args.zip))
        win._load_all()

    sys.exit(app.exec())


if __name__ == "__main__":
    main()
