"""Tile pyramid generator for Single-Capture Data Explorer.

Generates 8-bit greyscale PNG tiles from spectral data cubes.
Tile structure: explorer/tiles/{product}/{band}/{z}/{x}_{y}.png
"""

import gc
import json
import numpy as np
from pathlib import Path
from PIL import Image

TILE_SIZE = 256
MAX_ZOOM_LEVELS = 6  # Will adapt based on capture size


def _compute_zoom_levels(height, width):
    """Compute appropriate zoom levels for a capture of given dimensions."""
    max_dim = max(height, width)
    # Number of zoom levels so that max zoom has ~1:1 pixel mapping
    num_levels = max(1, int(np.ceil(np.log2(max_dim / TILE_SIZE))) + 1)
    return min(num_levels, MAX_ZOOM_LEVELS)


def _normalize_to_uint8(arr, method="percentile", return_params=False, global_range=None):
    """Normalize array to 0-255 range for 8-bit PNG.
    
    Parameters
    ----------
    arr : 2D numpy array
    method : str
        Normalization method ("percentile" or "minmax")
    return_params : bool
        If True, return normalization params
    global_range : tuple, optional
        (vmin, vmax) to use for all bands (preserves relative brightness)
    
    Returns
    -------
    np.ndarray : uint8 normalized array
    or
    (np.ndarray, dict) : if return_params=True
    """
    arr = np.array(arr)
    if global_range is not None:
        vmin, vmax = global_range
    elif method == "percentile":
        vmin, vmax = np.nanpercentile(arr, [2, 98])
    else:
        vmin, vmax = np.nanmin(arr), np.nanmax(arr)
    
    # Handle invalid ranges (all NaN, all same value, etc.)
    if not np.isfinite(vmin) or not np.isfinite(vmax) or vmax <= vmin:
        result = np.zeros_like(arr, dtype=np.uint8)
        if return_params:
            return result, {"vmin": float(vmin) if np.isfinite(vmin) else 0.0,
                           "vmax": float(vmax) if np.isfinite(vmax) else 1.0,
                           "method": method, "valid": False}
        return result
    
    scaled = (arr - vmin) / (vmax - vmin)
    scaled = np.clip(scaled, 0, 1)
    result = (scaled * 255).astype(np.uint8)
    
    if return_params:
        return result, {"vmin": float(vmin), "vmax": float(vmax),
                       "method": method, "valid": True}
    return result


def _generate_tiles_for_band(arr, outdir, zoom_levels, method="percentile", global_range=None):
    """Generate tile pyramid for a single 2D band array.
    
    Parameters
    ----------
    arr : 2D numpy array
    outdir : Path
    zoom_levels : int
    method : str
    global_range : tuple, optional
        Shared normalization range across bands
    
    Returns
    -------
    dict : normalization params
    """
    outdir = Path(outdir)
    outdir.mkdir(parents=True, exist_ok=True)
    
    h, w = arr.shape
    
    # Normalize full-resolution array and record params
    arr_norm, norm_params = _normalize_to_uint8(arr, method=method, return_params=True,
                                                global_range=global_range)
    
    for z in range(zoom_levels):
        zoom_dir = outdir / str(z)
        zoom_dir.mkdir(exist_ok=True)
        
        # Downsample for this zoom level
        scale = 2 ** (zoom_levels - 1 - z)
        if scale == 1:
            zoom_arr = arr_norm
        else:
            new_h = h // scale
            new_w = w // scale
            zoom_arr = arr_norm[:new_h * scale, :new_w * scale].reshape(
                new_h, scale, new_w, scale
            ).mean(axis=(1, 3)).astype(np.uint8)
        
        # Slice into tiles
        zh, zw = zoom_arr.shape
        tiles_y = int(np.ceil(zh / TILE_SIZE))
        tiles_x = int(np.ceil(zw / TILE_SIZE))
        
        for ty in range(tiles_y):
            for tx in range(tiles_x):
                y0 = ty * TILE_SIZE
                x0 = tx * TILE_SIZE
                y1 = min(y0 + TILE_SIZE, zh)
                x1 = min(x0 + TILE_SIZE, zw)
                
                tile_data = zoom_arr[y0:y1, x0:x1]
                
                if tile_data.shape[0] < TILE_SIZE or tile_data.shape[1] < TILE_SIZE:
                    padded = np.zeros((TILE_SIZE, TILE_SIZE), dtype=np.uint8)
                    padded[:tile_data.shape[0], :tile_data.shape[1]] = tile_data
                    tile_data = padded
                
                img = Image.fromarray(tile_data, mode='L')
                img.save(zoom_dir / f"{tx}_{ty}.png", optimize=True)
        
        print(f"    Zoom {z}: {tiles_x}x{tiles_y} tiles ({zw}x{zh} pixels)")
    
    return norm_params


def _generate_spectra(cube, outdir, product_key, step=8):
    """Extract subsampled spectra and save as raw float32 binary.
    
    Parameters
    ----------
    cube : 3D numpy array (h, w, bands)
    outdir : Path
    product_key : str
    step : int
        Spatial subsampling step (e.g., every 8th pixel)
    
    Returns
    -------
    dict : spectra metadata for manifest
    """
    h, w, num_bands = cube.shape
    y_idx = np.minimum(np.arange(0, h, step), h - 1)
    x_idx = np.minimum(np.arange(0, w, step), w - 1)
    spectra = cube[y_idx[:, None], x_idx[None, :], :].astype(np.float32)
    
    spectra_dir = outdir / "spectra"
    spectra_dir.mkdir(parents=True, exist_ok=True)
    spectra_path = spectra_dir / f"{product_key}.bin"
    spectra.tofile(spectra_path)
    
    print(f"    Spectra: {spectra_path} ({len(x_idx)}×{len(y_idx)} samples × {num_bands} bands)")
    
    return {
        "step": int(step),
        "nx": int(len(x_idx)),
        "ny": int(len(y_idx)),
        "file": f"spectra/{product_key}.bin",
    }


def generate_explorer_tiles(capture, outdir, products):
    """Generate tile pyramids for all bands of all products.
    
    Parameters
    ----------
    capture : CaptureData
    outdir : Path
    products : dict
    
    Returns
    -------
    dict : manifest data
    """
    outdir = Path(outdir)
    tiles_dir = outdir / "tiles"
    tiles_dir.mkdir(parents=True, exist_ok=True)
    
    manifest = {
        "capture": {
            "name": capture.meta.get("capture_name", "unknown"),
            "dimensions": {},
        },
        "products": {}
    }
    
    # ── L1C ──────────────────────────────────────────────────────────────────
    if products.get("L1C"):
        print(f"\n{'='*50}\n  Explorer Tiles: L1C\n{'='*50}")
        cube, wls, lat, lon, ds, var_names = capture.load_spectral("*.L1C.nc", "rhot")
        
        h, w = cube.shape[:2]
        zoom_levels = _compute_zoom_levels(h, w)
        
        product_key = "L1C_rhot"
        product_dir = tiles_dir / product_key
        
        # Global normalization for consistent RGB colors
        flat = cube.reshape(-1, cube.shape[2])
        global_vmin, global_vmax = np.nanpercentile(flat, [2, 98])
        
        bands = []
        for i, (var, wl) in enumerate(zip(var_names, wls)):
            band_name = f"band_{i:03d}"
            band_dir = product_dir / band_name
            print(f"  Band {band_name} ({wl:.1f} nm)...")
            norm_params = _generate_tiles_for_band(cube[:, :, i], band_dir, zoom_levels,
                                                   global_range=(global_vmin, global_vmax))
            bands.append({
                "id": band_name,
                "wavelength": float(wl),
                "variable": var,
                "norm": norm_params,
            })
        
        spectra_meta = _generate_spectra(cube, outdir, product_key)
        
        manifest["products"][product_key] = {
            "level": "L1C",
            "quantity": "rhot",
            "ac": None,
            "bands": bands,
            "zoom_levels": zoom_levels,
            "dimensions": {"height": h, "width": w},
            "spectra": spectra_meta,
            "extent": {
                "lon_min": float(np.nanmin(lon)),
                "lon_max": float(np.nanmax(lon)),
                "lat_min": float(np.nanmin(lat)),
                "lat_max": float(np.nanmax(lat)),
            }
        }
        
        ds.close()
        del cube
        gc.collect()
    
    # ── L2A ──────────────────────────────────────────────────────────────────
    for qty, ac_dict in products.get("L2A", {}).items():
        for ac_name, info in ac_dict.items():
            prefix = info["prefix"]
            if prefix is None:
                continue
            glob = f"*.L2A.{qty}.{ac_name}.nc"
            
            print(f"\n{'='*50}\n  Explorer Tiles: L2A {qty} ({ac_name})\n{'='*50}")
            
            try:
                cube, wls, lat, lon, ds, var_names = capture.load_spectral(glob, prefix)
            except FileNotFoundError:
                print(f"  Skipped: file not found")
                continue
            
            h, w = cube.shape[:2]
            zoom_levels = _compute_zoom_levels(h, w)
            
            product_key = f"L2A_{qty}_{ac_name}"
            product_dir = tiles_dir / product_key
            
            # Global normalization for consistent RGB colors
            flat = cube.reshape(-1, cube.shape[2])
            global_vmin, global_vmax = np.nanpercentile(flat, [2, 98])
            
            bands = []
            for i, (var, wl) in enumerate(zip(var_names, wls)):
                band_name = f"band_{i:03d}"
                band_dir = product_dir / band_name
                print(f"  Band {band_name} ({wl:.1f} nm)...")
                norm_params = _generate_tiles_for_band(cube[:, :, i], band_dir, zoom_levels,
                                                       global_range=(global_vmin, global_vmax))
                bands.append({
                    "id": band_name,
                    "wavelength": float(wl),
                    "variable": var,
                    "norm": norm_params,
                })
            
            spectra_meta = _generate_spectra(cube, outdir, product_key)
            
            manifest["products"][product_key] = {
                "level": "L2A",
                "quantity": qty,
                "ac": ac_name,
                "bands": bands,
                "zoom_levels": zoom_levels,
                "dimensions": {"height": h, "width": w},
                "spectra": spectra_meta,
                "extent": {
                    "lon_min": float(np.nanmin(lon)),
                    "lon_max": float(np.nanmax(lon)),
                    "lat_min": float(np.nanmin(lat)),
                    "lat_max": float(np.nanmax(lat)),
                }
            }
            
            ds.close()
            del cube
            gc.collect()
    
    # ── Masks ────────────────────────────────────────────────────────────────
    manifest["masks"] = {}
    try:
        l2a_rrs_acs = products.get("L2A", {}).get("RRS", {})
        if l2a_rrs_acs:
            ac_name = list(l2a_rrs_acs.keys())[0]
            glob = f"*.L2A.RRS.{ac_name}.nc"
            print(f"\n{'='*50}\n  Explorer Tiles: Masks\n{'='*50}")
            
            cube, wls, lat, lon, ds, var_names = capture.load_spectral(glob, "Rrs")
            
            if "pixel_flags" in ds.variables:
                pixel_flags = np.array(ds["pixel_flags"]).astype(np.uint32)
                h, w = pixel_flags.shape
                zoom_levels = _compute_zoom_levels(h, w)
                
                mask_dir = tiles_dir / "masks"
                mask_types = {
                    "cloud": 1 << 1,
                    "cloud_shadow": 1 << 2,
                    "land": 1 << 0,
                }
                
                for mask_name, bit in mask_types.items():
                    mask_arr = ((pixel_flags & bit) != 0).astype(np.uint8) * 255
                    mask_outdir = mask_dir / mask_name
                    print(f"  Mask: {mask_name} ({np.sum(mask_arr > 0)} pixels)")
                    _generate_tiles_for_band(mask_arr, mask_outdir, zoom_levels, method="minmax")
                    
                    manifest["masks"][mask_name] = {
                        "zoom_levels": zoom_levels,
                        "dimensions": {"height": h, "width": w},
                    }
            
            ds.close()
            del cube
            gc.collect()
    except Exception as e:
        print(f"  Mask generation skipped: {e}")
    
    # Write manifest
    manifest_path = outdir / "manifest.json"
    with open(manifest_path, "w") as fh:
        json.dump(manifest, fh, indent=2)
    print(f"\n  Saved: {manifest_path}")
    
    return manifest
