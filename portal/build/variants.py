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


def variants(products) -> dict:
    """{(level, group, method): label} of the variants that preferred() keeps: the pictures and facts made from them are
    of other settings than the defaults (unmasked ...), which the site shows with a badge."""
    return {(p[1], p[2], p[3]): p[4] for p in preferred(products) if p[4] and str(p[1]).startswith("L2")}
