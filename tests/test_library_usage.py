"""portal.build.library_usage: the room the library takes, and its products against their records."""
import json
import os

from portal.build import library_usage


def capture(lib, name, files, record=None):
    d = lib / "captures" / name
    for rel, size in files.items():
        p = d / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"x" * size)
    if record is not None:
        (d / "capture.json").write_text(json.dumps(record))
    return d


def asset(d, rel, **over):
    st = (d / rel).stat()
    return {"href": rel, "roles": ["data"], "size": st.st_size, "mtime": st.st_mtime, "sha256": "0" * 64, **over}


def test_sizes_by_kind_year_and_satellite_and_the_checks(tmp_path):
    lib = tmp_path / "library"
    a = capture(lib, "venice_2025-03-01T10-00-00Z", {"H.20250301.venice.L1A.nc": 100, "H.20250301.venice.L1C.nc": 200, "images/rgb.webp": 5, "work/x/tmp.nc": 1000, "input/l1a.nc": 50})
    (a / "capture.json").write_text(json.dumps({"properties": {"platform": "HYPSO-2"}, "assets": {
        "H.20250301.venice.L1A.nc": asset(a, "H.20250301.venice.L1A.nc"), "H.20250301.venice.L1C.nc": asset(a, "H.20250301.venice.L1C.nc", size=999),
        "H.20250301.venice.L2A.RRS.x.nc": {"href": "H.20250301.venice.L2A.RRS.x.nc", "size": 1, "mtime": 0, "sha256": "1" * 64}}}))
    b = capture(lib, "erie_2026-07-01T16-00-00Z", {"H.20260701.erie.L2A.RRS.acolite.nc": 300})
    (b / "capture.json").write_text(json.dumps({"properties": {"platform": "HYPSO-1"}, "assets": {}}))
    os.utime(b / "H.20260701.erie.L2A.RRS.acolite.nc", (0, 0))
    capture(lib, "nowhere_2026-01-01T00-00-00Z", {"input/l1a.nc": 7})                                     # not processed: no record
    out = library_usage.measure(lib)
    assert out["captures"] == 3
    assert out["kinds"]["L1A"] == {"bytes": 100, "files": 1} and out["kinds"]["work"]["bytes"] == 1000 and out["kinds"]["inputs"]["bytes"] == 57
    assert out["years"]["2025"]["captures"] == 1 and out["years"]["2026"]["captures"] == 2
    assert out["satellites"]["HYPSO-2"]["bytes"] > 1000 and out["satellites"]["unknown"]["captures"] == 1
    r = out["records"]
    assert (r["checked"], r["missing"], r["size"], r["changed"], r["unrecorded"], r["without_record"]) == (3, 1, 1, 0, 1, 1)
    assert r["examples"]["unrecorded"] == ["erie_2026-07-01T16-00-00Z/H.20260701.erie.L2A.RRS.acolite.nc"]
    assert out["largest"][0]["capture"] == "venice_2025-03-01T10-00-00Z"


def test_write_keeps_one_history_entry_a_day(tmp_path):
    capture(tmp_path / "library", "venice_2025-03-01T10-00-00Z", {"x.L1A.nc": 10})
    reports = tmp_path / "reports"
    reports.mkdir()
    library_usage.write(tmp_path, reports)
    out = library_usage.write(tmp_path, reports)
    assert len(out["history"]) == 1 and out["bytes"] == 10
    assert json.loads((reports / "library_usage.json").read_text())["captures"] == 1


def test_the_worker_measures_the_library_when_set(tmp_path):
    from portal.web.admin import Jobs
    j = Jobs(tmp_path, tmp_path, tmp_path, tmp_path / "logs")
    assert "library" not in j.due()                                  # 0 hours: by hand only
    j.setting = lambda k: {"library_every": 24}.get(k, 0)
    assert [k for k in j.due() if k != "layout"] == ["library"]          # (layout: the daily folder check)
    (tmp_path / "library_usage.json").write_text("{}")
    assert [k for k in j.due() if k != "layout"] == []                                           # measured just now
    assert j.commands()["library"][:4] == ["nice", "-n", "19", "ionice"] and "portal.library_usage" in j.commands()["library"]


def test_checksums_find_changed_contents_and_go_oldest_first(tmp_path):
    import hashlib
    from portal.build import library_checksums
    lib = tmp_path / "library"
    a = capture(lib, "venice_2025-03-01T10-00-00Z", {"a.L1A.nc": 10, "b.L1C.nc": 20, "c.L2A.nc": 30})
    sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()   # noqa: E731
    rec = {n: {"href": n, "size": (a / n).stat().st_size, "sha256": sha(a / n)} for n in ("a.L1A.nc", "b.L1C.nc", "c.L2A.nc")}
    rec["gone.L2B.nc"] = {"href": "gone.L2B.nc", "size": 5, "sha256": "0" * 64}
    (a / "capture.json").write_text(json.dumps({"assets": rec}))
    (a / "b.L1C.nc").write_bytes(b"y" * 20)                         # same size, other bytes
    reports = tmp_path / "reports"
    reports.mkdir()
    t = [1000.0]
    r = library_checksums.verify(tmp_path, reports, now=lambda: t[0])
    assert r["done"] and r["checked"] == 4 and r["differs"] == ["venice_2025-03-01T10-00-00Z/b.L1C.nc"] and r["missing"] == ["venice_2025-03-01T10-00-00Z/gone.L2B.nc"]
    t[0] = 2000.0
    (a / "c.L2A.nc").touch()
    saved = json.loads((reports / "library_checksums.json").read_text())["verified"]
    saved["venice_2025-03-01T10-00-00Z/a.L1A.nc"][0] = 1              # a verified long ago: first of a limited run
    out = json.loads((reports / "library_checksums.json").read_text()); out["verified"] = saved
    (reports / "library_checksums.json").write_text(json.dumps(out))
    r = library_checksums.verify(tmp_path, reports, most_gb=1e-8, now=lambda: t[0])
    assert r["checked"] == 1 and json.loads((reports / "library_checksums.json").read_text())["verified"]["venice_2025-03-01T10-00-00Z/a.L1A.nc"] == [2000, "ok"]
