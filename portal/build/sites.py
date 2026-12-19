"""Which matchup sites a capture has: ``python -m portal.sites SITES.yaml ...`` writes ``<reports>/sites.json``.

A site belongs to a capture when it is inside the capture's outline; for a capture without outline (not processed), when
the capture's target is the site's. An entry may name its ``network``; without it, it is AERONET-OC. hypso-calval's
WATERHYPERNET list (sites_hypernets.yaml) names its targets in ``hypso_names`` and its network ``hypernets``.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

import yaml
from portal.common import config

FILE = "sites.json"


def inside(lon: float, lat: float, ring) -> bool:
    """Point in a longitude/latitude ring (even-odd), also across the date line."""
    x0 = ring[0][0]                                               # continuous, relative to the first corner
    xs = [(x - x0 + 180) % 360 - 180 - ((lon - x0 + 180) % 360 - 180) for x, _ in ring]
    ys = [y - lat for _, y in ring]
    odd = False
    for k in range(len(ring)):
        x1, y1, x2, y2 = xs[k - 1], ys[k - 1], xs[k], ys[k]
        if (y1 > 0) != (y2 > 0) and 0 < x1 - y1 * (x2 - x1) / (y2 - y1):
            odd = not odd
    return odd


def rings(geometry) -> list:
    c = geometry.get("coordinates", [])
    return [c[0]] if geometry.get("type") == "Polygon" else [p[0] for p in c] if geometry.get("type") == "MultiPolygon" else []


NETWORKS = {"hypernets": "WATERHYPERNET", "waterhypernet": "WATERHYPERNET"}   # as the portal names them


def read_sites(paths) -> list[dict]:
    """The sites, each once; a site can belong to several targets (or none: then only its outline finds it)."""
    out: dict = {}
    for path in paths:
        for s in yaml.safe_load(Path(path).expanduser().read_text())["sites"]:
            targets = s.get("hypso_names") or ([s["hypso_name"]] if s.get("hypso_name") else [])
            name = s.get("aoc_name") or s.get("name") or s["hypso_name"]
            network = s.get("network", "AERONET-OC")
            network = NETWORKS.get(network.lower(), network)
            site = out.setdefault((network, name), {"name": name, "network": network, "lat": float(s["latitude"]),
                                                    "lon": float(s["longitude"]), "place": s.get("place"), "targets": []})
            site["targets"] += [t.lower() for t in targets if t.lower() not in site["targets"]]
    return list(out.values())


def aimed(capture, site) -> bool:
    return (capture.get("target") or "").lower() in site["targets"]


def places_of(captures, found: dict, sites) -> dict[str, str]:
    """{capture: place of the site it was aimed at}; only sites whose list names a place."""
    out = {}
    for c in captures:
        place = next((sites[k]["place"] for k in found.get(c["name"], []) if sites[k]["place"] and aimed(c, sites[k])), None)
        place = place or next((s["place"] for s in sites if s["place"] and aimed(c, s)), None)
        if place:
            out[c["name"]] = place
    return out


def sites_of(captures, footprints: dict, sites) -> dict[str, list[int]]:
    """{capture: indices of its sites}."""
    out = {}
    for c in captures:
        outline = rings(footprints[c["name"]]) if c["name"] in footprints else []
        found = [k for k, s in enumerate(sites)
                 if (any(inside(s["lon"], s["lat"], r) for r in outline) if outline else aimed(c, s))]
        if found:
            out[c["name"]] = found
    return out


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("sites", nargs="+")
    parser.add_argument("--catalog", type=Path, default=config.catalog())
    parser.add_argument("--reports", type=Path, default=config.reports())
    args = parser.parse_args(argv)
    catalog, reports = args.catalog.expanduser(), args.reports.expanduser()
    sites = read_sites(args.sites)
    captures = json.loads((catalog / "captures.json").read_text())["captures"]
    footprints = {f["id"]: f["geometry"] for f in json.loads((catalog / "footprints.json").read_text())["features"]}
    found = sites_of(captures, footprints, sites)
    reports.mkdir(parents=True, exist_ok=True)
    new = reports / f".{FILE}.{os.getpid()}"
    new.write_text(json.dumps({"sites": sites, "captures": found, "places": places_of(captures, found, sites)}, ensure_ascii=False))
    new.replace(reports / FILE)
    print(f"{len(sites)} sites, {len(found)} captures with a site")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
