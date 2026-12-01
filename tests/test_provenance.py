import json
import sqlite3

import netCDF4

from portal import provenance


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
                 "masking": ["land, saturated"], "georeferencing": ["indirect"], "format": ["3.0"], "profile": ["standard"], "processed": ["2026-12-02"]}
    assert provenance.update(tmp_path / "catalog", tmp_path / "reports") == (0, 1)
