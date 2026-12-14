"""Which of a capture's products the portal's pictures and facts use.

A capture's folder in hypso-workflow's library holds the results of every profile that ran on it: the defaults with plain
names (``.L2A.RRS.ocsmart.nc``) and variants with a label (``.L2A.RRS.ocsmart.unmasked.nc``, from the AC paper's or the
SNR's unmasked runs). Pictures and facts are one per method: the plain result when there is one, else a variant (POLYMER
and ACOLITE of the paper's captures exist unmasked only).
"""
from __future__ import annotations


def preferred(products) -> list:
    """products: (file, level, group, method, label, ...); labelled L2 products are left out where the same
    (level, group, method) exists without a label, and of several variants the first by name is kept."""
    plain = {(p[1], p[2], p[3]) for p in products if not p[4]}
    out, seen = [], set()
    for p in products:
        key = (p[1], p[2], p[3])
        if p[4] and str(p[1]).startswith("L2") and (key in plain or key in seen):
            continue
        if p[4] and str(p[1]).startswith("L2"):
            seen.add(key)
        out.append(p)
    return out


def main_l1c(folder, products, images=None) -> str | None:
    """The L1C a capture's pictures are placed with: the one its images were made from (hypso-workflow images.json
    source.l1c, in ``images``, default the capture's images/, so that positions match the map picture), else the plain
    one, else the shortest name (a capture processed with a georeferencing label only, ``.L1C.direct.nc``, has no plain
    L1C)."""
    import json
    from pathlib import Path
    l1cs = [p[0] for p in products if p[1] == "L1C"]
    try:
        made = json.loads((Path(images or Path(folder) / "images") / "images.json").read_text())["source"]["l1c"]
    except (OSError, ValueError, KeyError, TypeError):
        made = None
    if made in l1cs:
        return made
    plain = [p[0] for p in products if p[1] == "L1C" and not p[4]]
    return (plain or sorted(l1cs, key=lambda f: (len(f), f)) or [None])[0]


GEOREF_KINDS = ("direct", "indirect")


def georef_of(label) -> tuple[str, str]:
    """(the rest, the georeferencing kind) of a file label: its last part when that is direct or indirect
    ("v31v2spec-direct" -> ("v31v2spec", "direct")); ("", "") for none."""
    parts = [x for x in str(label or "").split("-") if x]
    kind = parts.pop() if parts and parts[-1] in GEOREF_KINDS else ""
    return "-".join(parts), kind


def versions(folder, products) -> dict:
    """{version: (its images folder, its products)} of a capture's georeferencing versions (TODO 164): "" the main one,
    of the kind of the L1C its images/ were made from (with the L1A and anything without a georeferencing), and each
    other kind that has its own L1C (hypso-workflow images/<kind>/: "direct" beside indirect files). The products of a
    version have the georeferencing taken out of their labels, so that the pictures treat them as plain results."""
    from pathlib import Path
    folder = Path(folder)
    l1c = main_l1c(folder, products)
    main = georef_of(next((p[4] for p in products if p[0] == l1c), ""))[1]
    groups: dict[str, list] = {}
    for p in products:
        rest, kind = georef_of(p[4])
        georeferenced = str(p[1] or "").startswith(("L1B", "L1C", "L2"))
        groups.setdefault(kind if georeferenced else main, []).append((p[0], p[1], p[2], p[3], rest or None, *p[5:]))
    out = {"": (folder / "images", groups.pop(main, []))}
    for kind, items in groups.items():
        if any(p[1] == "L1C" for p in items):
            out[kind] = (folder / "images" / kind, items)
        else:                                       # no L1C of its own: with the main ones, as before
            out[""][1].extend((p[0], p[1], p[2], p[3], "-".join(x for x in (p[4], kind) if x), *p[5:]) for p in items)
    return out


def variants(products) -> dict:
    """{(level, group, method): label} of the variants that preferred() keeps: the pictures and facts made from them are
    of other settings than the defaults (unmasked ...), which the site shows with a badge."""
    return {(p[1], p[2], p[3]): p[4] for p in preferred(products) if p[4] and str(p[1]).startswith("L2")}
