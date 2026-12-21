"""TODO 178: AC products made without the day's ancillary data, made again once the data is there."""
import json
import time

import netCDF4

from portal.build import ancillary_rerun as ar

OLD = "venice_2026-10-01T10-12-00Z"            # months ago: MERRA-2 should be out
NEW = "erie_2026-12-20T16-30-00Z"              # yesterday: only GEOS-IT
NOW = time.mktime((2026, 12, 22, 12, 0, 0, 0, 0, 0)) - time.timezone


def library(tmp_path, values: dict, onboard=()):
    caps = {}
    for name, vals in values.items():
        folder = tmp_path / "library" / "captures" / name[-20:-16] / f"{name[-20:-16]}_{name[-15:-13]}" / name
        folder.mkdir(parents=True)
        tools = {}
        if any(v.startswith("Toybox") for v in vals):
            f = f"{name}.toybox.nc"
            with netCDF4.Dataset(folder / f, "w") as ds:
                ds.ac_ancillary = "none: fixed values (onboard)" if name in onboard else "none: fixed values (onboard); RuntimeError: no ancillary files"
            tools[f] = ["toybox", "2026.12d"]
        caps[name] = {"values": {"ancillary": vals}, "tools": tools}
    (tmp_path / "reports").mkdir(exist_ok=True)
    (tmp_path / "reports" / "provenance.json").write_text(json.dumps({"version": 3, "captures": caps}))


class Session:
    """The ocean data server: these files are there."""
    def __init__(self, there):
        self.there, self.asked = set(there), []

    def get(self, url, stream=True, timeout=60):
        name = url.rsplit("/", 1)[1]
        self.asked.append(name)
        ok = any(name.startswith(t) for t in self.there)

        class R:
            status_code = 200 if ok else 404
            def iter_content(self, n): return iter([b"\x89HDF\r\n\x1a\n" if ok else b"<html>"])
            def __enter__(self): return self
            def __exit__(self, *a): return False
        return R()


def test_finds_only_what_lacked_the_data(tmp_path):
    library(tmp_path, {OLD: ["ACOLITE: none, fixed values", "OC-SMART: GMAO MERRA-2", "Toybox: climatology (MERRA-2 2015-2024)"],
                       NEW: ["ACOLITE: GMAO", "Toybox: none, fixed values"],
                       "nuuk_2026-11-01T14-00-00Z": ["Toybox: none, fixed values", "POLYMER: NASA GMAO"]}, onboard=["nuuk_2026-11-01T14-00-00Z"])
    found = ar.candidates(tmp_path, tmp_path / "reports")
    assert [(c["capture"], c["method"]) for c in found] == [(OLD, "acolite"), (OLD, "toybox"), (NEW, "toybox")]   # onboard asked: left alone


def test_waits_for_the_data_then_checks_it_downloads(tmp_path):
    library(tmp_path, {OLD: ["ACOLITE: none, fixed values"], NEW: ["ACOLITE: none, fixed values", "Toybox: none, fixed values"]})
    found = {(c["capture"], c["method"]): c for c in ar.candidates(tmp_path, tmp_path / "reports")}
    assert ar.files_for(found[(NEW, "acolite")], NOW) == []                       # MERRA-2 not before four weeks
    assert ar.files_for(found[(NEW, "toybox")], NOW) == [["GMAO_IT.20261220T160000.MET.NRT.nc", "GMAO_IT.20261220T170000.MET.NRT.nc"]]
    assert ar.available(found[(OLD, "acolite")], NOW, Session(["GMAO_MERRA2.20261001T10"])) is None   # the next hour is missing
    assert ar.available(found[(OLD, "acolite")], NOW, Session(["GMAO_MERRA2.20261001T1"])) == "GMAO_MERRA2"


def test_starts_one_method_and_waits_a_week_before_trying_again(tmp_path):
    library(tmp_path, {OLD: ["ACOLITE: none, fixed values", "Toybox: climatology (MERRA-2)"], NEW: ["Toybox: none, fixed values"],
                       "goa_2026-09-01T05-00-00Z": ["Toybox: none, fixed values"]})
    started = []
    start = lambda m, names: started.append((m, names)) or 7  # noqa: E731
    r = ar.run(tmp_path, tmp_path / "reports", tmp_path, most=5, now=NOW, session=Session(["GMAO_MERRA2", "GMAO_IT"]), start=start)
    assert started == [("toybox", ["goa_2026-09-01T05-00-00Z", OLD, NEW])] and r["started"] == "reprocess 7: toybox for 3 captures"
    kept = json.loads((tmp_path / "reports" / ar.FILE).read_text())
    assert kept["tries"][f"{NEW} toybox"][0]["result"] == "reprocess 7"
    started.clear()
    ar.run(tmp_path, tmp_path / "reports", tmp_path, most=5, now=NOW + 86400, session=Session(["GMAO_MERRA2", "GMAO_IT"]), start=start)
    assert started == [("acolite", [OLD])]                                        # the toybox ones wait a week
    started.clear()
    r = ar.run(tmp_path, tmp_path / "reports", tmp_path, most=5, now=NOW + 9 * 86400, session=Session([]), start=start)
    assert started == [] and len(r["no_data"]) == 4                              # no data: nothing starts, tried again later


def test_listing_writes_nothing(tmp_path):
    library(tmp_path, {OLD: ["ACOLITE: none, fixed values"]})
    r = ar.run(tmp_path, tmp_path / "reports", tmp_path, most=3, now=NOW, session=Session(["GMAO_MERRA2"]), start=lambda m, n: 1, listing=True)
    assert r["ready"] == {"acolite": [OLD]} and r["started"] is None and not (tmp_path / "reports" / ar.FILE).exists()


def test_the_worker_runs_it_at_night_only_when_set(tmp_path):
    from portal.web.admin import Jobs
    j = Jobs(tmp_path, tmp_path, tmp_path, tmp_path / "logs")
    hour = lambda h: time.mktime((2026, 12, 9, h, 30, 0, 0, 0, -1))  # noqa: E731   (local time)
    assert "ancillary_night" not in j.due(hour(3))                               # 0 a night at first: off
    j.setting = lambda k: {"ancillary_reruns": 3, "ancillary_hour": 1}.get(k, 0)
    assert "ancillary_night" in j.due(hour(3)) and "ancillary_night" not in j.due(hour(12))
    assert j.commands()["ancillary_night"][-2:] == ["--most", "3"]
    (tmp_path / "logs").mkdir()
    (tmp_path / "logs" / "x_ancillary_night.log").write_text("")
    assert "ancillary_night" not in j.due(time.time())
