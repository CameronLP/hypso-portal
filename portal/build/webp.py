"""The website's copies of the analysis figures: lossless WebP next to each PNG, and ``page.json`` pointing to them.

The analysis (``src/``) writes PNG, which stays for papers. Lossless WebP has exactly the same pixels at about half the size,
so pages load faster and the view-only copy (``portal.demo``) only copies. ``portal.reports`` does this for every new page;
for pages made before: ``python -m portal.webp [--reports DIR] [--workers N]`` (does only what is missing; PNGs are kept).
"""
from __future__ import annotations

import argparse
import json
import os
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from portal.common import config
from portal.common.paths import MARKER, PAGE, capture_files



def figure_names(value):
    """The pictures a page.json shows."""
    if isinstance(value, dict):
        if isinstance(value.get("src"), str):
            yield value["src"]
        for v in value.values():
            yield from figure_names(v)
    elif isinstance(value, list):
        for v in value:
            yield from figure_names(v)


def save_webp(png: Path, out: Path) -> None:
    """``png`` as lossless WebP at ``out``, written to a temporary name first."""
    from PIL import Image
    part = out.with_name(f".{out.name}.part")
    with Image.open(png) as image:
        image.convert("RGBA" if image.mode in ("RGBA", "LA", "P") else "RGB").save(part, "WEBP", lossless=True, method=4)
    os.replace(part, out)


def web_copy(png: Path) -> Path:
    """``png`` as lossless WebP beside it, made again only when the PNG is newer."""
    out = png.with_suffix(".webp")
    if not (out.is_file() and out.stat().st_mtime >= png.stat().st_mtime):
        save_webp(png, out)
    return out


def _renamed(value, names: dict):
    if isinstance(value, dict):
        return {k: (names.get(v, v) if k == "src" and isinstance(v, str) else _renamed(v, names)) for k, v in value.items()}
    if isinstance(value, list):
        return [_renamed(v, names) for v in value]
    return value


def web_figures(folder: Path) -> int:
    """Every PNG that ``folder/page.json`` shows gets its WebP; then page.json names the WebP (replaced in one step, so a
    reader sees the old or the new page, never half). How many were made or already there."""
    folder = Path(folder)
    try:
        page = json.loads((folder / PAGE).read_text())
    except ValueError:                                             # not a page this knows: left as it is
        return 0
    names = {}
    for name in sorted(set(figure_names(page))):
        file = (folder / name).resolve()
        if Path(name).suffix.lower() != ".png" or not file.is_relative_to(folder.resolve()) or not file.is_file():
            continue
        web_copy(file)
        names[name] = name[:-4] + ".webp"
    if names:
        part = folder / f".{PAGE}.part"
        part.write_text(json.dumps(_renamed(page, names), allow_nan=False))
        os.replace(part, folder / PAGE)
    return len(names)


def _one(folder: Path) -> tuple[str, int | str]:
    try:
        return str(folder), web_figures(folder)
    except Exception as error:  # noqa: BLE001  (one bad page does not stop the others)
        return str(folder), f"FAILED: {error}"


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--workers", type=int, default=2)
    args = parser.parse_args(argv)
    folders = sorted(p.parent for p in capture_files(args.reports.expanduser(), "*", MARKER) if (p.parent / PAGE).is_file()
                     and '.png"' in (p.parent / PAGE).read_text())
    print(f"{len(folders)} pages with PNG figures", flush=True)
    failed = 0
    with ProcessPoolExecutor(args.workers) as pool:
        for folder, result in pool.map(_one, folders):
            failed += isinstance(result, str)
            print(f"{folder}: {result}", flush=True)
    print(f"done, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
