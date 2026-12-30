"""A static copy of the portal, for any web server that only serves files: ``python -m portal.demo OUT [--analysis N] [--zip]``.

``--view-only``: a copy only for looking at the library (no accounts, simulated or not; no basket, orders, requests, processing or
downloads), for example for a university web space. ``--newest N``: only the N newest captures, for a smaller copy.
``--datasets NAMES``: only the captures of these datasets, and only these datasets listed (for example the validation sites:
``--datasets aoc_matchups,hypernets_matchups``). ``--validation-captures``: with ``--datasets``, also the captures the
Validation pages count that are in none of these datasets, as captures in the library only (so that each point has its capture).
``--name NAME``: the folder's name in the address, when it is built under another (e.g. OUT.new, renamed when done).
``--moved-from OLD``: also a folder OLD-redirect beside it, to be uploaded as OLD: its page sends visitors (and bookmarks, with the
place in the page) on to NAME.
Smaller, for a web space with a quota: ``--lossy Q`` writes the analysis figures as lossy WebP of quality Q (80: about half the
size, hard to tell apart on screen; the portal keeps them lossless), ``--map-only`` keeps only the north-up picture of each
product (not the swath as recorded, about 40% of the swath pictures; the copy then offers only north up). ``--slim`` applies
them to a copy made before instead of making one.
``--update``: brings a copy made before up to the portal's data (only what is new or changed is copied, what is gone removed),
given the options it was made with; ``scripts/viewer_sync.sh`` runs it and uploads the copy.

Copied: the site, the catalog (processed captures only, without folders and checksums), the RGB pictures, the swath pictures, and
the analysis (figures as WebP) of the N newest captures that have one. Not copied: products (NetCDF), CSV files, accounts, orders,
requests, the list of captures on the servers. Accounts are simulated in the visitor's browser (``demo/demo.js``) with made-up people.
"""
import argparse
import fnmatch
import json
import os
import re
import shutil
import sys
from pathlib import Path

from portal.common.paths import MARKER, PAGE, report_dir, shard      # MARKER: finished; it names the source files, so it is not copied
from portal.common import config, security
from portal.build.validation import HYPSO_SATELLITES, overview_path, view_dir
from portal.build.webp import figure_names, save_webp
from portal.web.hides import site_hides
from portal.web.featured import featured_list
from portal.web.popular import popular_list

DEMO = config.CODE / "demo/demo.js"
SITE = config.CODE / "site"
PICTURES = ("thumb.webp", "map.webp", "rgb.webp")
PRIVATE = re.compile(r"/home/|/var/tmp/|\b\d{1,3}(?:\.\d{1,3}){3}:\d+|[\w.+-]+@[\w-]+\.[a-z]{2,}", re.I)      # nothing like these may be in the copy
README = """HYPSO Data Portal, demo
=======================
A static copy: open index.html through a web server (not by double-clicking the file). No PHP, database or other setup is needed.

folk.ntnu.no
1. Put the folder "{name}" into your webedit folder: webedit.ntnu.no/<username> (network directory), or with SFTP/SCP
   /web/folk/<username> on one of NTNU's login servers.
2. Open https://<username>.folk.ntnu.no/{name}/

Everything in the folder can be seen by anyone who has the address. Search engines are asked to leave it out. To protect it with a
password, see "Password protect parts of your website" in NTNU's wiki. To remove the demo, delete the folder.
"""


def write(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def copy_report(source: Path, target: Path) -> int:
    """The analysis of one capture, its figures as WebP: copied when the page has them (portal.webp), else made (lossless)."""
    page = json.loads((source / PAGE).read_text())
    page["downloads"] = []
    text = json.dumps(page, ensure_ascii=False, separators=(",", ":"))
    done = 0
    for name in sorted(set(figure_names(page))):
        file = (source / name).resolve()
        if not file.is_relative_to(source.resolve()) or not file.is_file():
            continue
        out = (target / name).with_suffix(".webp")
        out.parent.mkdir(parents=True, exist_ok=True)
        if file.suffix.lower() == ".png":                          # a page from before portal.webp: made here, the source untouched
            save_webp(file, out)
        else:
            shutil.copyfile(file, out)
        text = text.replace(json.dumps(name, ensure_ascii=False), json.dumps(name[:-len(Path(name).suffix)] + ".webp", ensure_ascii=False))
        done += 1
    target.mkdir(parents=True, exist_ok=True)
    (target / PAGE).write_text(text, encoding="utf-8")
    return done


MOVED = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="hypso-moved" content="1">
<title>{title} has moved</title>
<link rel="canonical" href="../{name}/">
<script>location.replace("../{name}/" + location.hash);</script>
<meta http-equiv="refresh" content="0; url=../{name}/">
<style>body {{ font:16px/1.5 system-ui, sans-serif; margin:3rem auto; max-width:32rem; padding:0 1rem; color:#1c2430; }} a {{ color:#1a7fb0; }}</style>
</head>
<body>
<h1>{title} has moved</h1>
<p>This page is now at <a href="../{name}/">{name}</a>. Please update your bookmark.</p>
</body>
</html>
"""


def moved(folder: Path, name: str, title: str) -> Path:
    """The page at an old name that sends visitors on to the new one, the place in the page (#/...) kept. Only a folder that is
    new, or holds such a page only, is written."""
    page = folder / "index.html"
    if folder.exists() and ([p.name for p in folder.iterdir()] != ["index.html"] or 'name="hypso-moved"' not in page.read_text() and "has moved</title>" not in page.read_text()):
        raise SystemExit(f"{folder} holds something else than a moved page: not touched")
    folder.mkdir(parents=True, exist_ok=True)
    page.write_text(MOVED.format(name=name, title=title))
    return page


VIEW_README = """HYPSO Viewer: a view-only copy of the HYPSO Data Portal
=======================================================
A static copy for looking at the data library: Explore, Files, Datasets, the pictures and analysis pages. No accounts, orders,
requests or downloads. Open index.html through a web server (not by double-clicking the file); no PHP, database or other setup.
"""


MAP_ONLY = '<meta name="hypso-swaths" content="map">\n'                   # the copy has only the north-up product pictures


def slim(out: Path, lossy: int = 0, map_only: bool = False) -> dict:
    """A copy made smaller: the analysis figures as lossy WebP of quality ``lossy`` (a figure that would not get smaller is kept),
    and with ``map_only`` the swath pictures as recorded removed (the north-up ``*_map.webp`` kept, and the page told). Run again
    it changes nothing more (lossy figures are marked by a list in reports/lossy.json)."""
    from PIL import Image
    told = {"figures": 0, "swaths": 0, "saved_mb": 0.0}
    saved = 0
    if map_only:
        index = out / "index.html"
        text = index.read_text()
        if MAP_ONLY not in text:
            index.write_text(text.replace("<title>", MAP_ONLY + "<title>", 1))
        for f in (out / "swaths").rglob("*.webp"):
            if not f.stem.endswith("_map"):
                saved += f.stat().st_size
                f.unlink()
                told["swaths"] += 1
    if lossy:
        mark = out / "reports/lossy.json"
        done = set(json.loads(mark.read_text())) if mark.is_file() else set()
        for f in sorted((out / "reports").rglob("*.webp")):
            key = str(f.relative_to(out))
            if key in done:
                continue
            part = f.with_name("." + f.name + ".part")
            with Image.open(f) as image:
                image.convert("RGBA" if image.mode in ("RGBA", "LA", "P") else "RGB").save(part, "WEBP", quality=lossy, method=6)
            if part.stat().st_size < f.stat().st_size:
                saved += f.stat().st_size - part.stat().st_size
                part.chmod(0o644)
                part.replace(f)
                told["figures"] += 1
            else:
                part.unlink()
            done.add(key)
        write(mark, sorted(done))
        mark.chmod(0o644)
    told["saved_mb"] = round(saved / 1e6)
    return told


def site_files(out: Path, view_only: bool) -> None:
    """The website itself (the portal's site/, its index.html made for a copy) into OUT; the data stay as they are."""
    shutil.copytree(SITE, out, dirs_exist_ok=True)
    index = (out / "index.html").read_text()
    script = '<script src="app.js" type="module"></script>'
    if script not in index:
        raise SystemExit("index.html has changed: where is app.js loaded?")
    first = "" if view_only else '<script src="demo.js"></script>\n'
    head = ('<meta name="robots" content="noindex, nofollow">\n'                     # web space sends no headers: the policy as a tag
            f'<meta http-equiv="Content-Security-Policy" content="{security.policy(meta=True)}">\n'
            + ('<meta name="hypso-view" content="1">\n' if view_only else ""))
    index = index.replace("<title>", head + "<title>", 1).replace(script, first + script)
    if view_only:                                                                     # its name: HYPSO Viewer (before app.js runs too)
        index = index.replace("<title>HYPSO Data Portal</title>", "<title>HYPSO Viewer</title>").replace('>HYPSO Data Portal</a>', '>HYPSO Viewer</a>', 1)
    (out / "index.html").write_text(index)
    if not view_only:
        shutil.copyfile(DEMO, out / "demo.js")
    for p in SITE.rglob("*"):                                          # readable on the web space
        (out / p.relative_to(SITE)).chmod(0o755 if p.is_dir() else 0o644)


def put(source: Path, target: Path) -> None:
    """A file copied whole or not at all (a stopped run leaves a hidden .part, never a short file that looks new)."""
    part = target.with_name("." + target.name + ".part")
    shutil.copyfile(source, part)
    st = source.stat()
    os.utime(part, ns=(st.st_atime_ns, st.st_mtime_ns))             # the source's time, as rsync -a keeps it: either one may update
    part.replace(target)


def newer(source: Path, copy: Path) -> bool:
    """For --update: the copy is missing, or the source changed after it was copied (a copied file has its source's time, as
    with rsync -a; an analysis page, which is rewritten, the time it was written)."""
    try:
        return source.stat().st_mtime > copy.stat().st_mtime
    except FileNotFoundError:
        return True


def relayout(out: Path) -> int:
    """For --update: capture folders of an older layout (OUT/<part>/<capture>) moved to OUT/<part>/YYYY/YYYY_MM/<capture>,
    as the library, instead of copied again."""
    moved = 0
    for part in ("files", "swaths", "reports"):
        for folder in list((out / part).glob("*")):
            target = (out / part).joinpath(*shard(folder.name), folder.name)
            if folder.is_dir() and shard(folder.name) != ("undated",) and not target.exists():
                target.parent.mkdir(parents=True, exist_ok=True)
                folder.rename(target)
                moved += 1
    return moved


def prune(out: Path, keep: dict[str, set[str]]) -> int:
    """For --update: the folders under OUT/files, swaths and reports that are not a capture of the copy now (keep: their
    paths, YYYY/YYYY_MM/<capture>), removed: the captures gone, and folders of older layouts."""
    gone = 0
    for part, paths in keep.items():
        inside = {"/".join(p.split("/")[:i]) for p in paths for i in range(1, p.count("/") + 1)}   # the year and month folders
        def walk(folder: Path, rel: str) -> None:
            nonlocal gone
            for f in list(folder.iterdir()) if folder.is_dir() else []:
                r = f"{rel}{f.name}"
                if not f.is_dir() or r in paths:
                    continue
                if r in inside:
                    walk(f, r + "/")
                else:
                    shutil.rmtree(f)
                    gone += 1
        walk(out / part, "")
    return gone


def value_field(name: str) -> str | None:
    """The product field of a values file (f_<field>_map.v.png), else None."""
    return name[2:-len("_map.v.png")] if name.startswith("f_") and name.endswith("_map.v.png") else None


def wants_values(patterns: str):
    """--values: "all", or fields and patterns (chl_*,tsm_yoc); the masks (flags) and quality flags (q_*) come with any, for
    the readout's mask names. "" : none."""
    if not patterns:
        return lambda field: False
    globs = ["*"] if patterns.strip() == "all" else [g.strip() for g in patterns.split(",") if g.strip()] + ["flags", "q_*"]
    return lambda field: any(fnmatch.fnmatchcase(field, g) for g in globs)


def build(out: Path, catalog: Path, reports: Path, analysis: int, view_only: bool = False, newest: int = 0, unprocessed: bool = False, hidden: dict | None = None, featured: list | None = None, popular: list | None = None, site_name: str = "", update: bool = False, map_only: bool = False, values: str = "", datasets: list[str] | None = None, validation_captures: bool = False) -> dict:
    """The copy into OUT. ``update``: OUT is a copy made before; only files new or changed since are copied, the swath
    pictures as recorded are left out with ``map_only``, the analysis pages copied again are taken off reports/lossy.json
    (so that slim makes them lossy again), and the captures no longer in it are removed."""
    site_files(out, view_only)
    data = json.loads((catalog / "captures.json").read_text())
    captures = [c for c in data["captures"] if c["processed"] or unprocessed]       # unprocessed: as in the portal, with their outline and facts only
    if datasets:                                                       # only the captures of these datasets, listed in these only
        counted = {c for sat in HYPSO_SATELLITES if validation_captures and overview_path(reports, sat).is_file()      # HYPSO-2's and HYPSO-1's
                   for c in json.loads(overview_path(reports, sat).read_text()).get("captures", [])}
        kept = []
        for c in captures:
            if mine := [m for m in c["datasets"] if m["dataset"] in datasets]:
                kept.append({**c, "datasets": mine})
            elif c["name"] in counted and c["datasets"]:               # in the Validation pages' statistics: in the library only, as the
                kept.append({**c, "datasets": [{**c["datasets"][0], "dataset": "_library", "matchups": 0}]})   # portal's captures in no dataset
        captures = kept
    if newest:
        captures = sorted(captures, key=lambda c: c["time"], reverse=True)[:newest]
    names = {c["name"] for c in captures}
    made, counts = [], {"captures": len(captures), "pictures": 0, "swaths": 0, "values": 0, "analysis": 0, "figures": 0}
    value_ok, valued = wants_values(values), {}                      # valued: {capture: [fields whose values are in the copy]}
    keep: dict[str, set[str]] = {"files": set(), "swaths": set(), "reports": set()}
    lossy = out / "reports/lossy.json"
    if update:
        counts["moved"] = relayout(out)
    redone: set[str] = set()                                           # analysis pages copied again (update)
    for c in sorted(captures, key=lambda c: c["time"], reverse=True):     # files/<capture>/..., as the site asks for them
        for d in c["datasets"][:1]:                                    # one folder per capture, whichever dataset lists it
            folder, short = Path(d["folder"]), "/".join([*shard(c["name"]), c["name"]])   # YYYY/YYYY_MM/<capture>, as the library
            keep["files"].add(short)
            keep["swaths"].add(short)
            for p in PICTURES:
                if (folder / "images" / p).is_file() and (not update or newer(folder / "images" / p, out / "files" / short / "images" / p)):
                    (out / "files" / short / "images").mkdir(parents=True, exist_ok=True)
                    put(folder / "images" / p, out / "files" / short / "images" / p)
                    counts["pictures"] += 1
            swaths = report_dir(reports / "swaths", folder, c["name"])
            if swaths and swaths.is_dir():
                # also those of a georeferencing version, in its folder (direct/, indirect/), as rsync would
                wanted = {str(p.relative_to(swaths)) for p in swaths.rglob("*.webp") if p.is_file() and not (update and map_only and not p.stem.endswith("_map"))}
                wanted |= {str(p.relative_to(swaths)) for p in swaths.rglob("*.v.png") if value_field(p.name) and value_ok(value_field(p.name))}   # the values under the mouse
                here = out / "swaths" / short
                if update and here.is_dir():                                   # pictures the portal no longer has
                    for p in sorted(here.rglob("*"), reverse=True):            # files before their folders
                        if p.is_file() and str(p.relative_to(here)) not in wanted:
                            p.unlink()
                        elif p.is_dir() and not any(p.iterdir()):
                            p.rmdir()
                for name in sorted(wanted):
                    if not update or newer(swaths / name, here / name):
                        (here / name).parent.mkdir(parents=True, exist_ok=True)
                        put(swaths / name, here / name)
                        counts["values" if name.endswith(".v.png") else "swaths"] += 1
                if fields := sorted({value_field(Path(n).name) for n in wanted if n.endswith(".v.png") and "/" not in n}):
                    valued[c["name"]] = fields
            report = report_dir(reports, folder, c["name"])
            if report and (report / MARKER).is_file() and (report / PAGE).is_file() and (counts["analysis"] < analysis):
                keep["reports"].add(short)
                if not update or newer(report / PAGE, out / "reports" / short / PAGE):
                    if update and (out / "reports" / short).is_dir():
                        shutil.rmtree(out / "reports" / short)             # its figures may have other names now
                    counts["figures"] += copy_report(report, out / "reports" / short)
                    redone.add(f"reports/{short}/")
                    print(f"{short}: analysis", flush=True)
                counts["analysis"] += 1
                made.append(c["name"])                                # the site reads available.json as capture names
    if update:
        counts["removed"] = prune(out, keep)
        if lossy.is_file():                                            # figures copied again, or gone: off the list
            write(lossy, [k for k in json.loads(lossy.read_text()) if (out / k).is_file() and not any(k.startswith(r) for r in redone)])
    folders = {}
    for c in captures:                                                 # the folders only tell the copies apart
        for x in [*c["datasets"], *c["products"]]:
            x["folder"] = folders.setdefault(x["folder"], f"f{len(folders)}")
            x.pop("sha256", None)
    write(out / "catalog/captures.json", {**data, "captures": captures})
    sets = json.loads((catalog / "datasets.json").read_text())
    number = {d["name"]: sum(any(m["dataset"] == d["name"] for m in c["datasets"]) for c in captures) for d in sets["datasets"]}
    write(out / "catalog/datasets.json", {**sets, "datasets": [{**d, "captures": number[d["name"]]} for d in sets["datasets"] if number[d["name"]]]})
    outlines = json.loads((catalog / "footprints.json").read_text())
    outlines["features"] = [f for f in outlines["features"] if (f.get("properties") or {}).get("name", f.get("id")) in names]
    write(out / "catalog/footprints.json", outlines)
    write(out / "reports/available.json", made)
    write(out / "reports/hidden.json", {"site": {k: v for k, v in (hidden or {}).items() if k in names}})   # hidden as bad quality by an admin, as in the portal
    write(out / "reports/featured.json", {"featured": [f for f in (featured or []) if f["capture"] in names]})   # the front page's featured ones
    write(out / "reports/popular.json", {"popular": [f for f in (popular or []) if f["capture"] in names]})     # and its Popular, as it was when made
    for name in ("places", "sites", "facts", "swaths", "renders", "provenance", "stats", "tle"):
        if not (reports / f"{name}.json").is_file():
            continue
        value = json.loads((reports / f"{name}.json").read_text())
        if isinstance(value.get("captures"), dict):
            value["captures"] = {k: v for k, v in value["captures"].items() if k in names}
        if name == "renders":                                         # the values the copy has: these fields, else none
            value["captures"] = {k: {**v, "values": valued.get(k, [])} for k, v in value["captures"].items()}
        write(out / f"reports/{name}.json", value)
    if overview_path(reports).is_file():                               # Validation (TODO 174): the statistics are the portal's, of all its
        for sat in HYPSO_SATELLITES:                                   # matchups; the points and capture links only of the captures here.
            file, folder = overview_path(reports, sat), view_dir(reports, sat)   # Each HYPSO satellite's own (HYPSO-1: validation/hypso1/)
            mine = out / "reports" / folder.relative_to(reports)
            if not file.is_file():                                     # HYPSO-1 without matchups: none in the copy either
                if HYPSO_SATELLITES[sat]:
                    shutil.rmtree(mine, ignore_errors=True)
                continue
            value = json.loads(file.read_text())
            value["captures"] = [c for c in value.get("captures", []) if c in names]
            value["unmatched"] = {c: u for c, u in value.get("unmatched", {}).items() if c in names}
            for ref in value.get("references", {}).values():
                ref["pairs"] = [p for p in ref.get("pairs", []) if p[1] in names]
            write(out / "reports" / file.relative_to(reports), value)
            for name in value["captures"]:                             # each capture's own files: in validation/, whatever its satellite
                if (reports / "validation" / f"{name}.json").is_file():
                    write(out / "reports/validation" / f"{name}.json", json.loads((reports / "validation" / f"{name}.json").read_text()))
                    for suffix in (".matchups.csv", ".spectra.csv"):      # its rows, to download
                        if (reports / "validation" / f"{name}{suffix}").is_file():
                            shutil.copyfile(reports / "validation" / f"{name}{suffix}", out / "reports/validation" / f"{name}{suffix}")
            sats = folder / "satellites.json"                          # the Satellites view: its statistics of all matchups, its points only
            if sats.is_file():                                         # of the captures here
                value = json.loads(sats.read_text())
                for s in value.get("sensors", []):
                    here = [i for i, m in enumerate(s.get("matchups", [])) if m[1] in names]
                    s["matchups"], s["satellite"] = [s["matchups"][i] for i in here], [s["satellite"][i] for i in here]
                    s["hypso"] = {k: [v[i] for i in here] for k, v in s.get("hypso", {}).items()}
                write(mine / "satellites.json", value)
            else:
                (mine / "satellites.json").unlink(missing_ok=True)
            shutil.rmtree(mine / "report", ignore_errors=True)         # copied whole each time: what the portal no longer has goes
            for path in sorted((folder / "report").rglob("*")):        # with the hyperspectral part (WATERHYPERNET)
                if path.is_file() and path.name != "report.json" and not any(part.startswith(".") for part in path.relative_to(reports).parts):   # the analysis, of all
                    # matchups; not report.json, hypso-analysis' record of the run (its folders), which the site does not read
                    (out / "reports" / path.relative_to(reports)).parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(path, out / "reports" / path.relative_to(reports))
        shutil.rmtree(out / "validation", ignore_errors=True)         # where copies made before 2026-12-25 put the analysis by mistake
    servers: dict[str, list[str]] = {}                                 # what can be asked for in the demo: the captures that it has
    for c in captures:
        servers.setdefault(c.get("satellite") or "HYPSO-2", []).append(c["name"])
    if not view_only:
        write(out / "reports/server_captures.json", {"captures": servers})
    (out / "README.txt").write_text((VIEW_README + "\n" + README.split("\n", 3)[3] if view_only else README).format(name=site_name or out.name))
    for p in out.rglob("*"):
        p.chmod(0o755 if p.is_dir() else 0o644)
    out.chmod(0o755)
    return counts


def leaks(out: Path) -> list[str]:
    """Paths, addresses and e-mail addresses in the data of the copy (not in the site, which is public)."""
    found = []
    for p in [*out.glob("catalog/*"), *out.glob("reports/**/*.json")]:
        hits = {m[0] for m in PRIVATE.finditer(p.read_text(encoding="utf-8"))}
        if hits:
            found.append(f"{p.relative_to(out)}: {', '.join(sorted(hits)[:3])}")
    return found


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("out", type=Path, help="a new folder; its name is part of the address")
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    parser.add_argument("--analysis", type=int, default=10, metavar="N", help="with the figures of the N newest captures that have them (default 10)")
    parser.add_argument("--zip", action="store_true", help="also OUT.zip")
    parser.add_argument("--view-only", action="store_true", help="only for looking: no accounts (not even simulated), basket, orders, requests or downloads")
    parser.add_argument("--newest", type=int, default=0, metavar="N", help="only the N newest processed captures (default: all)")
    parser.add_argument("--datasets", default="", metavar="NAMES", help="only the captures of these datasets (names as in the catalog, comma-separated), "
                        "and only these datasets listed; for example aoc_matchups,hypernets_matchups (default: all)")
    parser.add_argument("--validation-captures", action="store_true", help="with --datasets: also the captures the Validation pages count that are in none of "
                        "these datasets, as captures in the library only (each point on those pages then has its capture)")
    parser.add_argument("--accounts", type=Path, default=config.accounts(), help="the portal's accounts: only the captures hidden for everyone (and why) are taken from it")
    parser.add_argument("--name", default="", help="the folder's name in the address (default: OUT's name); for building under another name")
    parser.add_argument("--moved-from", action="append", default=[], metavar="OLD", help="also OLD-redirect/index.html beside OUT, to upload as OLD: it sends visitors on to NAME (may be given more than once)")
    parser.add_argument("--unprocessed", action="store_true", help="also the captures not processed yet, as the portal lists them (without pictures)")
    parser.add_argument("--lossy", type=int, default=0, metavar="Q", help="the analysis figures as lossy WebP of quality Q (1-100; 80 about halves them)")
    parser.add_argument("--map-only", action="store_true", help="only the north-up picture of each product, not the swath as recorded")
    parser.add_argument("--values", default="", metavar="FIELDS", help='the values under the mouse (and the filters by value) of these products: "all", or fields and '
                        'patterns such as "chl_*,tsm_yoc" (the masks and quality flags come with them). All are about as big as the rest of the copy')
    parser.add_argument("--site", action="store_true", help="only renew the website's files in OUT, a copy made before (its data stay); view-only as it was made")
    parser.add_argument("--slim", action="store_true", help="apply --lossy and --map-only to OUT, a copy made before, instead of making one")
    parser.add_argument("--update", action="store_true", help="bring OUT, a copy made before, up to the portal's data: only what is new or changed is copied, what is gone removed; "
                        "give the options it was made with (--view-only, --analysis, --lossy, --map-only, --name, --datasets, --validation-captures)")
    args = parser.parse_args()
    out = args.out.expanduser().resolve()
    if not 0 <= args.lossy <= 100:
        sys.exit("--lossy: a quality from 1 to 100")
    if args.site:
        if not (out / "catalog/captures.json").is_file():
            sys.exit(f"{out} is not a finished copy")
        before = (out / "index.html").read_text()
        site_files(out, 'name="hypso-view"' in before)
        if MAP_ONLY in before:                                         # slimmed before: keep saying so
            index = out / "index.html"
            index.write_text(index.read_text().replace("<title>", MAP_ONLY + "<title>", 1))
        print(f"the site files of {out} are now those of {SITE}")
        return
    if args.slim:
        if not (out / "catalog/captures.json").is_file():
            sys.exit(f"{out} is not a finished copy")
        told = slim(out, args.lossy, args.map_only)
        size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
        print(f"{told['figures']} figures made lossy, {told['swaths']} swath pictures removed, {told['saved_mb']} MB saved; {size / 1e6:.0f} MB in {out}")
        return
    if args.update:
        if not (out / "catalog/captures.json").is_file():
            sys.exit(f"{out} is not a finished copy: make it first, without --update")
        if ('name="hypso-view"' in (out / "index.html").read_text()) != args.view_only:
            sys.exit(f"{out} was made {'with' if not args.view_only else 'without'} --view-only: give the options it was made with")
    elif out.exists():
        sys.exit(f"{out} exists: remove it or give another name")
    name, title = args.name or out.name, "HYPSO Viewer" if args.view_only else "HYPSO Data Portal demo"
    chosen = [d for d in args.datasets.split(",") if d.strip()]
    known = {d["name"] for d in json.loads((args.catalog.expanduser() / "datasets.json").read_text())["datasets"]}
    if args.validation_captures and not chosen:
        sys.exit("--validation-captures: only with --datasets (without it every capture is in the copy)")
    if set(chosen) - known:
        sys.exit(f"--datasets: not in the catalog: {', '.join(sorted(set(chosen) - known))} (it has {', '.join(sorted(known))})")
    for old in args.moved_from:                                       # checked before the long part
        folder = out.parent / f"{old}-redirect"
        if old == name or (folder.exists() and [p.name for p in folder.iterdir()] != ["index.html"]):
            sys.exit(f"--moved-from {old}: {folder} holds other files, or it is the new name itself")
    counts = build(out, args.catalog.expanduser(), args.reports.expanduser(), args.analysis, args.view_only, args.newest, args.unprocessed, site_hides(args.accounts), featured_list(args.accounts), popular_list(args.accounts), site_name=args.name, update=args.update, map_only=args.map_only, values=args.values, datasets=chosen or None, validation_captures=args.validation_captures)
    if args.lossy or args.map_only:
        print(slim(out, args.lossy, args.map_only), flush=True)
    for old in args.moved_from:
        print(f"{moved(out.parent / f'{old}-redirect', name, title)}  (upload this folder as {old})")
    found = leaks(out)
    if found:
        sys.exit("private information in the copy, do not publish it:\n" + "\n".join(found))
    size = sum(p.stat().st_size for p in out.rglob("*") if p.is_file())
    print(", ".join(f"{v} {k}" for k, v in counts.items()) + f"; {size / 1e6:.0f} MB in {out}")
    if args.zip:
        print(shutil.make_archive(str(out), "zip", out.parent, out.name))


if __name__ == "__main__":
    main()
