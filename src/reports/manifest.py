"""A capture's analysis as data (``page.json``), which the website shows on the capture's own page.

The figures are files beside it; charts, tables and texts are in the JSON. Sections: toa, one per atmospheric correction
method, compare, quality, geometry, metadata, provenance, cite.
"""
from __future__ import annotations

import json
import math
import re
from html.parser import HTMLParser
from pathlib import Path

from reports.figures import get_caption

FORMAT = 1
METHODS = {"ocsmart": "OC-SMART", "machi": "MACHI", "dps": "DPS", "polymer": "POLYMER", "acolite": "ACOLITE"}
LEFT_OUT = re.compile(r"(ndci_map|fai_map|mask_pie|bgc_scatter|comparison_rgb_l1c_\w+)\.png$")   # not products, or shown elsewhere
COLUMNS = {"pixel": ("Flag", "Mask", "Pixels", "%"), "ocsmart": ("Value", "Pixels", "%")}


def clean(text) -> str:
    """Plain text: no emoji, single spaces, no dash as a placeholder."""
    text = re.sub(r"[\U0001F000-\U0001FAFF\u2139\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u200D]", "", str(text))
    text = re.sub(r"\s+", " ", text).strip()
    return "" if text in ("—", "N/A") else text.replace(" — ", ": ").replace("—", "-")


class _Blocks(HTMLParser):
    """The headings, tables and texts of a page body, in order."""

    def __init__(self):
        super().__init__()
        self.blocks, self.text, self.pre, self.row, self.rows, self.cell, self.skip = [], [], False, None, None, None, 0

    def flush(self, kind="text"):
        text = "".join(self.text)
        self.text = []
        text = text.strip("\n") if kind == "pre" else clean(text)
        if text:
            self.blocks.append({"type": kind, "text": text})

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "button", "svg"):
            self.skip += 1
        elif tag == "table":
            self.flush()
            self.rows = []
        elif tag == "tr" and self.rows is not None:
            self.row = []
        elif tag in ("td", "th") and self.row is not None:
            self.cell = []
        elif tag == "br" and self.cell is None:
            self.text.append("\n" if self.pre else " ")
        elif tag in ("h1", "h2", "h3", "h4", "p", "div", "li", "ul") and self.rows is None and not self.pre:
            self.flush()
        elif tag == "pre":
            self.flush()
            self.pre = True

    def handle_endtag(self, tag):
        if tag in ("script", "style", "button", "svg"):
            self.skip = max(0, self.skip - 1)
        elif tag in ("td", "th") and self.cell is not None:
            self.row.append(clean("".join(self.cell)))
            self.cell = None
        elif tag == "tr" and self.row is not None:
            self.rows.append(self.row)
            self.row = None
        elif tag == "table" and self.rows is not None:
            if self.rows:
                self.blocks.append({"type": "table", "rows": self.rows})
            self.rows = None
        elif tag == "pre":
            self.flush("pre")
            self.pre = False
        elif tag in ("h1", "h2", "h3", "h4") and self.rows is None:
            self.flush("heading")
        elif tag in ("p", "div", "li") and self.rows is None and not self.pre:
            self.flush()

    def handle_data(self, data):
        if not self.skip:
            (self.cell if self.cell is not None else self.text).append(data)


NOT_HERE = ("Click to copy", "Detailed per-pixel", "Raw name")
RGB = {"natural": "natural colours (640, 560, 480 nm)", "coastal": "coastal (560, 490, 430 nm)", "red-edge": "red edge (700, 600, 500 nm)"}
QUANTITY = {"rhot": "TOA reflectance", "rhos": "Surface reflectance", "Rrs": "Remote-sensing reflectance"}


def figure_title(name: str, default: str) -> str:
    """A readable name for the figures that the captions do not cover well."""
    stem = Path(name).stem
    if m := re.fullmatch(r"(rhot|rhos|Rrs)_rgb_(.+)", stem):
        return f"{QUANTITY[m[1]]}, {RGB.get(m[2], m[2])}"
    if m := re.fullmatch(r"(rhot|rhos|Rrs)_(sample|spectrum_mean|spectrum_std)", stem):
        return {"sample": "Three pixels: ", "spectrum_mean": "Mean of the capture: ", "spectrum_std": "Standard deviation: "}[m[2]] + QUANTITY[m[1]]
    if m := re.fullmatch(r"comparison_(rgb_diff|rgb_l2a|spectra)_\w+", stem):
        return {"rgb_diff": "RGB difference: Level 2A minus TOA", "rgb_l2a": "Level 2A RGB", "spectra": "Mean spectra before and after correction"}[m[1]]
    if m := re.fullmatch(r"(\w+)_rgb", stem):
        return f"{METHODS.get(m[1], m[1])} RGB"
    if stem == "ac_difference":
        return "Difference between the methods"
    return default.replace("Chlor A Oci", "Chlorophyll-a (OCI)").replace("Chl-a", "Chlorophyll-a (YOC)").replace(" Hist", ": distribution").replace(" Map", "")


def blocks(html: str) -> list[dict]:
    parser = _Blocks()
    parser.feed(html or "")
    parser.flush()
    return [b for b in parser.blocks if not (b["type"] == "text" and any(n in b["text"] for n in NOT_HERE))]


def plain(value):
    """A JSON value of a NetCDF attribute or a statistic."""
    if hasattr(value, "tolist"):
        value = value.tolist()
    if isinstance(value, dict):
        return {str(k): plain(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [plain(v) for v in value]
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value if isinstance(value, (int, float, bool, str)) or value is None else str(value)


def chart(path: Path) -> dict | None:
    """The lines of an interactive chart that the analysis wrote; None for anything but lines."""
    text = path.read_text()
    found = re.search(r"var data = (.*);\s*var layout = (.*);\s*var config", text, re.S)
    if not found:
        return None
    data, layout = json.loads(found[1]), json.loads(found[2])
    if not all(str(d.get("mode", "")).startswith("lines") for d in data):
        return None
    axis = lambda a: clean(a.get("title", "") if isinstance(a.get("title", ""), str) else a["title"].get("text", ""))  # noqa: E731
    return {"x": axis(layout.get("xaxis", {})), "y": axis(layout.get("yaxis", {})),
            "lines": [{"name": clean(d.get("name", "")), "x": d["x"], "y": d["y"]} for d in data]}


def place(name: str, methods) -> str:
    """The section of a figure, from its place in the output."""
    parts = name.split("/")
    method = next((m for m in methods if m in parts[:-1] or re.search(rf"_{m}\.png$", name)), None)
    if parts[0] == "masks" or parts[-1].startswith("pixel_flags"):
        return "quality"
    if parts[0] == "aux_products":
        return "geometry"
    if parts[0] == "comparison" and parts[1].startswith("L2"):
        return "compare"
    if parts[0] == "spectral_analysis" and method is None:
        return "toa"
    if method:
        return method
    return next(iter([m for m in methods if m == "ocsmart"]), "toa") if parts[0] == "bgc_products" else "toa"


def figures(outdir: Path, methods) -> dict[str, list]:
    """{section: [figure or chart]}; a chart replaces the picture of the same lines."""
    out: dict[str, list] = {}
    for path in sorted(outdir.rglob("*.png")):
        name = path.relative_to(outdir).as_posix()
        if "/" not in name or LEFT_OUT.search(name):
            continue
        title, text = get_caption(name)
        item = {"title": figure_title(name, clean(title)), "text": clean(text), "src": name}
        lines = path.with_name(path.stem + "_chart.html")
        # older naming: the method after "chart" (comparison_spectra_chart_dps.html)
        other = re.sub(r"_([a-z0-9]+)$", r"_chart_\1.html", path.stem)
        for candidate in (lines, path.with_name(other)):
            if candidate.is_file() and (c := chart(candidate)):
                item = {"title": item["title"], "text": item["text"], "chart": c}
                csv = path.with_suffix(".csv")
                if csv.is_file():
                    item["csv"] = csv.relative_to(outdir).as_posix()
                break
        out.setdefault(place(name, methods), []).append(item)
    for items in out.values():                                      # charts first, then the maps
        items.sort(key=lambda i: "chart" not in i)
    return out


def flag_tables(qc_flags: dict) -> list[dict]:
    out = []
    for product, data in (qc_flags or {}).items():
        for key, kind in (("pixel_flags", "pixel"), ("ocsmart_l2_flags", "ocsmart")):
            counts = ((data or {}).get(key) or {}).get("counts")
            if counts:
                out.append({"product": product, "kind": kind, "columns": COLUMNS[kind],
                            "rows": [[clean(v) if isinstance(v, str) else plain(v) for v in row] for row in counts]})
    return out


def product_tables(metadata: dict, variables: dict) -> list[dict]:
    return [{"product": p, "attributes": [[k, plain(v)] for k, v in (metadata.get(p) or {}).items()],
             "variables": [[v["name"], clean(v["shape"]), clean(v["dtype"]), clean(v["units"]), clean(v["long_name"])]
                           for v in variables.get(p) or []]} for p in dict.fromkeys([*metadata, *variables])]


def write_page(outdir, meta, granule_name, products, product_metadata, product_variables, qc_flags, mask_summary,
               ac_registry, tle_info, location=None) -> Path:
    from reports import html_report as h
    outdir = Path(outdir)
    methods = sorted({m for level in ac_registry.values() for acs in level.values() for m in acs},
                     key=lambda m: (m != "ocsmart", m))
    found = figures(outdir, methods)

    def text(build, *args):
        """One page's text; a page that fails does not cost the others."""
        try:
            return blocks(build(*args))
        except Exception as error:  # noqa: BLE001
            print(f"  page.json: {build.__name__} skipped: {error}")
            return []

    titles = {"toa": "Top of atmosphere", **{m: METHODS.get(m, m) for m in methods}, "compare": "Compare methods",
              "quality": "Quality", "geometry": "Geometry", "metadata": "Metadata", "provenance": "Provenance", "info": "About HYPSO", "cite": "Cite", "contact": "Contact"}
    sections = {key: {"id": key, "title": title, "figures": found.get(key, [])} for key, title in titles.items()}
    sections["quality"]["masks"] = plain(mask_summary) if mask_summary else None
    sections["quality"]["flags"] = flag_tables(qc_flags)
    sections["geometry"]["blocks"] = text(h._build_geometry_page, meta, product_metadata, ac_registry, tle_info or {})
    sections["metadata"]["blocks"] = text(h._build_capture_metadata_page, meta, granule_name)
    sections["metadata"]["products"] = product_tables(product_metadata, product_variables)
    sections["provenance"]["blocks"] = text(h._build_provenance_page, meta, product_metadata, products)
    sections["cite"]["blocks"] = text(h._build_citation_page, meta, product_metadata, products, granule_name)
    sections["info"]["blocks"] = text(h._build_info_page, meta, product_metadata, granule_name)
    sections["contact"]["blocks"] = text(h._build_contact_page, meta, product_metadata)
    keep = [s for s in sections.values() if any(v for k, v in s.items() if k not in ("id", "title"))]
    path = outdir / "page.json"
    path.write_text(json.dumps({"format": FORMAT, "capture": granule_name, "sections": keep,
                                "downloads": sorted(p.name for p in outdir.iterdir() if p.suffix in (".geojson", ".wkt") and p.name.startswith(granule_name))},
                               allow_nan=False))
    return path
