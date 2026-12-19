import json
import sqlite3

import netCDF4

from portal.build import provenance


def test_provenance(tmp_path):
    folder = tmp_path / "library/standard/captures/venice_1"
    folder.mkdir(parents=True)
    for name, attrs in (("a.L1C.nc", {"radiometric_file": "cal_v31.npz", "destriping_file": "None", "history": "2026: l1b from x, hypso-package 26.12.0 (git fcea03ad)", "product_format_version": "3.0"}),
                        ("a.L2A.RRS.ocsmart.nc", {"spectral_file": "s_v2.npz", "ac_tool": "ocsmart", "ac_version": "git:x", "ac_git_commit": "848b5fc20786a", "ac_git_dirty": "true"})):
        with netCDF4.Dataset(folder / name, "w") as ds:
            ds.setncatts(attrs)
    (folder / "capture.json").write_text(json.dumps({"properties": {"hypso:georeferencing": "indirect"}, "assets": {"a.L1C.nc": {"release": "V3.1", "created": "2026-12-01T15:00:00Z"}, "a.L2A.RRS.ocsmart.nc": {"release": "V3.1v2spec", "created": "2026-12-02T15:00:00Z"}}}))
    (folder / "state.json").write_text(json.dumps({"l2a.ocsmart": {"settings": {"masked": True, "mask_flags": ["land", "saturated"]}}, "fetch": {}}))
    (tmp_path / "catalog").mkdir()
    with sqlite3.connect(tmp_path / "catalog/catalog.sqlite") as db:
        db.execute("CREATE TABLE dataset_captures (dataset, capture, folder)")
        db.execute("CREATE TABLE products (folder, file, level, grp, method, label, size, sha256)")
        db.execute("INSERT INTO dataset_captures VALUES ('d', 'venice_1', ?)", (str(folder),))
        db.executemany("INSERT INTO products VALUES (?, ?, ?, ?, NULL, NULL, 1, 'x')", [(str(folder), "a.L1C.nc", "L1C", None), (str(folder), "a.L2A.RRS.ocsmart.nc", "L2A", "RRS")])
    assert provenance.update(tmp_path / "catalog", tmp_path / "reports") == (1, 0)
    v = json.loads((tmp_path / "reports/provenance.json").read_text())["captures"]["venice_1"]["values"]
    assert v == {"calibration": ["V3.1", "V3.1v2spec"], "radiometric": ["cal_v31.npz"], "spectral": ["s_v2.npz"], "destriping": ["none"], "package": ["26.12.0 (fcea03ad)"], "ocsmart": ["git:x (848b5fc2), modified"],
                 "masking": ["land, saturated"], "georeferencing": ["indirect"], "format": ["3.0"], "profile": ["standard"], "processed": ["2026-12-02"],
                 "release": ["OC-SMART untagged (848b5fc2) (modified)"]}
    (tmp_path / "ac_releases.yaml").write_text("ocsmart:\n  '848b5fc2': {tag: '2026.11', note: fork}\n")      # named later: the next run tags it, nothing read again
    assert provenance.update(tmp_path / "catalog", tmp_path / "reports") == (0, 1)
    c = json.loads((tmp_path / "reports/provenance.json").read_text())["captures"]["venice_1"]
    assert c["values"]["release"] == ["OC-SMART 2026.11 (modified)"] and c["releases"] == {"a.L2A.RRS.ocsmart.nc": "OC-SMART 2026.11 (modified)"}


def test_release_names():
    names = {"polymer": {"46e3bbab": {"tag": "2026.12"}}}
    assert provenance.release_of("polymer", "v2 (46e3bbab); eoread 75d2918a", names) == "POLYMER 2026.12"
    assert provenance.release_of("dps", "hypso 26.12.0 (fcea03ad)", names) == "DPS 26.12.0"
    assert provenance.release_of("acolite", "git checkout (15d17319)", names) == "ACOLITE untagged (15d17319)"


def test_ancillary_of_the_ac(tmp_path):
    """ac_ancillary (hypso-package PR #133): where an AC method's ozone, water vapour, pressure and wind came from, or
    none (fixed values), as the provenance field "ancillary" (the site's No ancillary badge)."""
    for name, value in (("a.L2A.RRS.toybox.nc", "none: fixed values (onboard); AncillaryError: no GMAO files"),
                        ("b.L2A.RRS.toybox.nc", "GMAO GEOS-IT (near real time) + OMI NO2 climatology")):
        with netCDF4.Dataset(tmp_path / name, "w") as ds:
            ds.setncatts({"ac_tool": "toybox", "ac_version": "bundle", "ac_ancillary": value})
    assert provenance.of_files(tmp_path, [("a.L2A.RRS.toybox.nc", "", True)])["ancillary"] == {"Toybox: none, fixed values"}
    assert provenance.of_files(tmp_path, [("b.L2A.RRS.toybox.nc", "", True)])["ancillary"] == {"Toybox: GMAO GEOS-IT (near real time)"}


def test_ancillary_of_every_method(tmp_path):
    """ac_ancillary of ACOLITE, POLYMER, OC-SMART (hypso-package PR) shortened; older ACOLITE files without it: the L2R
    in work/ (defaults: none)."""
    for name, tool, value in (("p.L2A.RRS.polymer.nc", "polymer", "NASA GMAO (POLYMER); POLYMER stops without ancillary data"),
                              ("o.L2A.RRS.ocsmart.nc", "ocsmart", "GMAO GEOS-IT (near real time) (OC-SMART)"),
                              ("a.L2A.RRS.acolite.nc", "acolite", "GMAO (ACOLITE); ozone 0.305 cm-atm, water vapour 4.73 g cm-2")):
        with netCDF4.Dataset(tmp_path / name, "w") as ds:
            ds.setncatts({"ac_tool": tool, "ac_version": "x", "ac_ancillary": value})
    got = provenance.of_files(tmp_path, [(n, "", True) for n in ("p.L2A.RRS.polymer.nc", "o.L2A.RRS.ocsmart.nc", "a.L2A.RRS.acolite.nc")])["ancillary"]
    assert got == {"POLYMER: NASA GMAO", "OC-SMART: GMAO GEOS-IT (near real time)", "ACOLITE: GMAO"}
    old = tmp_path / "old"
    (old / "work/acolite-unmasked/acolite").mkdir(parents=True)
    with netCDF4.Dataset(old / "b.L2A.RRS.acolite.unmasked.nc", "w") as ds:
        ds.setncatts({"ac_tool": "acolite", "ac_version": "x"})
    with netCDF4.Dataset(old / "work/acolite-unmasked/acolite/X_L2R.nc", "w") as ds:
        ds.setncatts({"uoz": 0.3, "uwv": 1.5, "uoz_default": 0.3, "uwv_default": 1.5})
    assert provenance.of_files(old, [("b.L2A.RRS.acolite.unmasked.nc", "", True)])["ancillary"] == {"ACOLITE: none, fixed values"}


def test_ancillary_climatology_short():
    from portal.build.provenance import ancillary_short
    assert ancillary_short("climatology (MERRA-2 monthly means 2015-2024) + OMI NO2 climatology; AncillaryError: no GMAO files") == "climatology (MERRA-2 monthly means 2015-2024)"
