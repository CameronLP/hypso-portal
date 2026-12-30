"""TODO 174: the portal's validation, from hypso-calval-shaped matchups through hypso-analysis' pairs and statistics to the
website's files, and the files' address."""
import json
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pytest

pytest.importorskip("hypso_calval")
pytest.importorskip("hypso_calval_analysis")
from hypso_calval.config import HypernetsConfig, MatchupConfig, OlciConfig, PaceConfig  # noqa: E402

from portal.build import validation  # noqa: E402
from test_api_keys import get, server  # noqa: E402,F401  (server: the fixture)

BANDS = (412, 443, 490, 560, 667)                     # hypso-analysis compares at these (its BANDS)


def write_matchups(root: Path, n: int = 6, gains=None, hypso1=()) -> None:
    """n captures at site AAOT (AERONET-OC) and the first at VEIT (WATERHYPERNET), in calval's per-capture CSVs; those
    numbered in ``hypso1`` are HYPSO-1's (satellite column and file name), the others HYPSO-2's by their file name only."""
    gains = gains or {"ocsmart": 1.2, "toybox": 0.8}
    for i in range(n):
        capture = f"aeronetvenice_2026-0{1 + i % 9}-0{1 + i % 9}T10-00-00Z"
        folder = root / "matchups" / "2026" / f"2026_0{1 + i % 9}" / capture
        folder.mkdir(parents=True)
        m, s = [], []
        for site, network in (("AAOT", "aeronet_oc"), *((("VEIT", "hypernets"),) if i == 0 else ())):
            base = {"matchup_id": f"{capture}__{site}", "capture": capture, "target": "aeronetvenice", "site": site, "network": network,
                    "hypso_time_utc": capture[14:24] + "T10:00:00+00:00"}
            ref = {b: 0.002 + 0.0005 * k + 0.0001 * i for k, b in enumerate(BANDS)}
            m.append({**base, "source": network, "window": "", "ac_method": "", "release": "", "time_diff_min": 5.0 * (i + 1), "mean_solar_zenith": 40.0, "rrs_geometry": "nadir",
                      "center_latitude": 45.31, "center_longitude": 12.51, "time_utc": capture[14:24] + "T10:05:00+00:00", "foq_chl": 1.5, "foq_wind": 4.0})
            s += [{**base, "source": network, "window": "", "ac_method": "", "release": "", "grid": "aeronet", "product": "rrs", "wavelength_nm": float(b), "mean": v}
                  for b, v in ref.items()]
            if network == "aeronet_oc":                   # the photometer's aerosol optical depth
                s += [{**base, "source": network, "window": "", "ac_method": "", "release": "", "grid": "aeronet", "product": "aod", "wavelength_nm": w, "mean": v}
                      for w, v in ((443.0, 0.2), (865.0, 0.1))]
            for method, gain in gains.items():
                row = {**base, "source": "hypso", "window": "calval", "ac_method": method, "release": "v31v2spec" if method == "ocsmart" else "v31"}
                m.append({**row, "time_diff_min": 0.0, "cv_median": 0.05, "percent_valid": 100.0, "passes_quality": True, "rrs_geometry": "nadir",
                          "file": f"HYPSO{1 if i in hypso1 else 2}_HSI.L2A.RRS.{method}.nc", **({"satellite": "HYPSO-1"} if i in hypso1 else {}),
                      "mean_solar_zenith": 40.0, "mean_sensor_zenith": 10.0, "mean_relative_azimuth": 90.0})
                s += [{**row, "grid": "aeronet", "product": "rrs", "wavelength_nm": float(b), "mean": gain * v} for b, v in ref.items()]
                s += [{**row, "grid": "native", "product": "rrs", "wavelength_nm": w, "mean": 0.003} for w in (400.0, 500.0, 600.0)]
        pd.DataFrame(m).to_csv(folder / "matchups.csv", index=False)
        pd.DataFrame(s).to_csv(folder / "spectra.csv", index=False)


def config_of(tmp_path):
    data = tmp_path / "data"
    return SimpleNamespace(data_dir=data, outputs_root=data / "matchups", tables_dir=data / "tables", aeronet_cache_dir=data / "aeronet_cache", matchups=MatchupConfig(box_size=3),
                           hypernets=HypernetsConfig(), pace=PaceConfig(enabled=False), olci=OlciConfig(),
                           processing=SimpleNamespace(methods=[SimpleNamespace(method="ocsmart"), SimpleNamespace(method="toybox")]))


SITES = [{"name": "AAOT", "network": "aeronet_oc", "latitude": 45.31, "longitude": 12.51}, {"name": "VEIT", "network": "hypernets", "latitude": 45.31, "longitude": 12.51},
         {"name": "Gloria", "network": "aeronet_oc", "latitude": 44.6, "longitude": 29.4}]


def test_statistics_and_capture_files(tmp_path):
    config = config_of(tmp_path)
    write_matchups(config.data_dir)
    out = validation.statistics(config, SITES)
    json.dumps(out, allow_nan=False)                                      # what the website reads: no NaN
    a = out["references"]["aeronet_oc"]
    assert a["methods"] == ["ocsmart", "toybox"] and a["matchups"] == 6 and out["releases"] == {"ocsmart": "v31v2spec", "toybox": "v31"}
    mdsa = {(r["method"], r["band"]): r.get("mdsa") for r in a["metrics"]}
    assert mdsa[("ocsmart", 560)] == pytest.approx(20) and mdsa[("toybox", 560)] == pytest.approx(25)        # gains 1.2 and 0.8
    assert {r["method"]: round(r["bias"], 3) for r in a["by_site"]} == {"ocsmart": 1.2, "toybox": 0.8}
    assert {r["band"] for r in a["site_metrics"]["AAOT"]} == set(BANDS)
    assert len(a["pairs"]) == 6 * 2 * len(BANDS) and a["pairs"][0][4] in ("ocsmart", "toybox")
    h = out["references"]["hypernets"]                                    # the same pairing against WATERHYPERNET
    assert h["matchups"] == 1 and {p[2] for p in h["pairs"]} == {"VEIT"}
    assert out["sites"]["AAOT"]["matchups"] == 6 and out["sites"]["VEIT"]["matchups"] == 1 and out["sites"]["Gloria"]["matchups"] == 0
    assert len(out["captures"]) == 6 and (config.tables_dir / "matchups.sqlite").is_file()

    reports = tmp_path / "reports"
    assert validation.capture_files(config, reports, sites=SITES) == 6
    first = json.loads((reports / "validation" / "aeronetvenice_2026-01-01T10-00-00Z.json").read_text())
    record = first["matchups"][0]["reference"]                            # the in-situ record: details, aerosol, where it comes from
    assert record["foq_chl"] == 1.5 and record["mean_solar_zenith"] == 40 and record["aod"] == [[443.0, 0.2], [865.0, 0.1]]
    assert record["data_level"] == "1.5" and "site=AAOT" in record["source_url"] and "year=2026&month=1&day=1" in record["source_url"]
    assert "aod" not in first["matchups"][1]["reference"] and "source_url" not in first["matchups"][1]["reference"]       # WATERHYPERNET
    rows = pd.read_csv(reports / "validation" / "aeronetvenice_2026-01-01T10-00-00Z.matchups.csv")       # the capture's rows, to download
    assert set(rows["capture"]) == {"aeronetvenice_2026-01-01T10-00-00Z"} and len(rows) == 6
    own = pd.read_csv(reports / "validation" / "aeronetvenice_2026-01-01T10-00-00Z.spectra.csv")
    assert set(own["product"]) == {"rrs", "aod"} and "aeronet_oc" in set(own["source"])
    assert "hypernets" not in set(own["source"]) and "VEIT" in set(own["site"])      # WATERHYPERNET's values: never in a file (CC BY-ND)
    veit = {s["method"]: s for s in first["matchups"][1]["sources"]}
    assert len(veit["hypernets"]["aeronet"]) == len(BANDS)                            # but in the JSON, for the charts
    assert [x["site"] for x in first["matchups"]] == ["AAOT", "VEIT"]
    sources = {s["method"]: s for s in first["matchups"][0]["sources"]}
    assert set(sources) == {"aeronet_oc", "ocsmart", "toybox"} and len(sources["ocsmart"]["aeronet"]) == len(BANDS) and len(sources["ocsmart"]["native"]) == 3
    assert sources["toybox"]["percent_valid"] == 100 and sources["aeronet_oc"]["time_diff_min"] == 5
    assert sources["toybox"]["file"] == "HYPSO2_HSI.L2A.RRS.toybox.nc" and "file" not in sources["aeronet_oc"]     # what the window was read from

    (reports / "validation" / "gone_2020-01-01T00-00-00Z.json").write_text("{}")            # no longer in the table: removed
    (reports / "validation" / "gone_2020-01-01T00-00-00Z.spectra.csv").write_text("")
    (reports / "validation" / validation.SATELLITES_FILE).write_text('{"sensors": []}')     # the Satellites view's: stays
    validation.capture_files(config, reports)
    assert not (reports / "validation" / "gone_2020-01-01T00-00-00Z.json").exists()
    assert (reports / "validation" / validation.SATELLITES_FILE).is_file()
    assert not (reports / "validation" / "gone_2020-01-01T00-00-00Z.spectra.csv").exists()

    assert validation.table_files(config, reports) == ["matchups.csv", "spectra.csv", "matchups.parquet", "spectra.parquet"]
    whole, served = pd.read_csv(config.tables_dir / "spectra.csv"), pd.read_csv(reports / "validation" / "tables" / "spectra.csv")
    assert "hypernets" in set(whole["source"]) and "hypernets" not in set(served["source"])
    assert len(served) == (whole["source"] != "hypernets").sum() and "hypernets" not in set(pd.read_parquet(reports / "validation" / "tables" / "spectra.parquet")["source"])
    assert (reports / "validation" / "tables" / "matchups.csv").read_bytes() == (config.tables_dir / "matchups.csv").read_bytes()
    assert not list((reports / "validation" / "tables").glob(".*"))


def test_other_satellites_are_never_scored(tmp_path):
    """PACE OCI's own product at the same matchups: never scored against the in-situ reference (only HYPSO is validated)."""
    config = config_of(tmp_path)
    write_matchups(config.data_dir, gains={"toybox": 0.8, "ocsmart": 1.2})
    for path in config.outputs_root.rglob("matchups.csv"):         # every capture also has a PACE OCI window
        m, s = pd.read_csv(path), pd.read_csv(path.with_name("spectra.csv"))
        h = m[(m["source"] == "hypso") & (m["ac_method"] == "ocsmart")].assign(source="pace_oci", ac_method="", release="", time_utc="2026-01-01T10:05:00+00:00")
        hs = s[(s["source"] == "hypso") & (s["ac_method"] == "ocsmart") & (s["grid"] == "aeronet")].assign(source="pace_oci", ac_method="", release="")
        pd.concat([m, h]).to_csv(path, index=False)
        pd.concat([s, hs.assign(mean=hs["mean"] / 1.2 * 1.1)]).to_csv(path.with_name("spectra.csv"), index=False)
    out = validation.statistics(config, SITES)
    a = out["references"]["aeronet_oc"]
    assert a["methods"] == ["ocsmart", "toybox"]                              # the profile's order; no PACE OCI
    assert out["operational"] == {"pace_oci": ["2026"]}                       # its years, for its notice on the Cite page
    assert not {r["method"] for r in a["metrics"]} & {"pace_oci"} and not {r[4] for r in a["pairs"]} & {"pace_oci"}
    assert len(a["pairs"]) == 6 * 2 * len(BANDS)


def test_site_pis_for_the_cite_page(tmp_path):
    """Each site's principal investigators, for the Cite page: AERONET-OC's from its newest file that names them (never
    the e-mail, never another site's), WATERHYPERNET's from the sites file."""
    config = config_of(tmp_path)
    write_matchups(config.data_dir)
    cache = config.aeronet_cache_dir
    cache.mkdir(parents=True)
    head = "AERONET Data Download (Version 3 SEAPRISM Processing)\nAERONET Version 3;\nVersion 3: Lwn Level 1.5,\nThe following data are cloud cleared.\n"
    (cache / "AAOT_2026-01-01_lev15.csv").write_text(head + "Contact: PI=Old_Name; PI Email=old@example.org\nAERONET_Site,Date(dd-mm-yyyy)\n")
    (cache / "AAOT_2026-02-01_lev15.csv").write_text(head + "Contact: PI=Hui_Feng_and_Heidi_M._Sosik; PI Email=pi@example.org\nAERONET_Site,Date(dd-mm-yyyy)\n")
    (cache / "AAOT_2026-03-01_lev15.csv").write_text("AERONET Data Download\nNo data\n")          # the newest names none: the one before
    (cache / "AAOT_2_2026-04-01_lev15.csv").write_text(head + "Contact: PI=Someone_Else; PI Email=x@example.org\n")   # another site
    sites = [SITES[0], {**SITES[1], "pi": "V. Brando (CNR)"}, SITES[2]]
    out = validation.statistics(config, sites)
    assert out["sites"]["AAOT"]["pi"] == ["Hui Feng", "Heidi M. Sosik"]
    assert out["sites"]["VEIT"]["pi"] == ["V. Brando (CNR)"] and out["sites"]["Gloria"]["pi"] == []
    assert "example.org" not in json.dumps(out) and out["operational"] == {}


def test_satellites_fetched_for_matchups_only(tmp_path, monkeypatch):
    """The nightly job's search of the other satellites: only matched captures lacking one, again after some days, at
    most SATELLITE_TRIES times, files already in the shared folder not fetched again."""
    from hypso_calval import olci, pace
    config = config_of(tmp_path)
    config.pace, config.olci = PaceConfig(enabled=True), OlciConfig(enabled=True)
    config.pace_dir, config.olci_dir = tmp_path / "shared" / "pace", tmp_path / "shared" / "olci"
    note = "aeronet_oc matchup, 1 HYPSO windows{}, f/Q chl 1.5 (aeronet_oc)"
    now = 1_800_000_000.0
    done = {"aeronetvenice_2026-01-01T10-00-00Z": {"status": "done", "notes": {"AAOT": note.format(", no PACE OCI granule on disk, OLCI S3A")}},
            "aeronetvenice_2026-01-02T10-00-00Z": {"status": "done", "notes": {"AAOT": note.format(", PACE OCI, OLCI S3A+S3B")}},           # has both
            "aeronetgloria_2026-01-03T10-00-00Z": {"status": "skipped", "notes": {"Gloria": "no AERONET-OC data"}},                         # no matchup
            "aeronetvenice_2026-01-04T10-00-00Z": {"status": "done", "notes": {"AAOT": note.format(", no OLCI window")}, "satellites": {"time": 0, "tries": 5}},
            "aeronetvenice_2026-01-05T10-00-00Z": {"status": "done", "notes": {"AAOT": note.format(", no OLCI product on disk")}, "satellites": {"time": now - 86400, "tries": 1}}}
    config.data_dir.mkdir(parents=True)
    (config.data_dir / "done.json").write_text(json.dumps(done))
    assert validation.wanting(config, done, now) == ["aeronetvenice_2026-01-01T10-00-00Z"]
    asked = []
    monkeypatch.setattr(pace, "search", lambda lat, lon, when, minutes, **k: asked.append(("pace", lat, lon, str(when)[:16], minutes)) or [{"umm": {"GranuleUR": "PACE_OCI.20260101T100000.L2.OC_AOP.V3_1.nc"}}])
    monkeypatch.setattr(pace, "download", lambda results, folder: [Path(folder).mkdir(parents=True, exist_ok=True), *(Path(folder) / pace.result_name(r) for r in results if (Path(folder) / pace.result_name(r)).write_text("x"))])
    product = SimpleNamespace(name="S3B_OL_2_WFR____20260101T100000.SEN3", kind="WFR")
    monkeypatch.setattr(olci, "search", lambda lat, lon, when, minutes, **k: asked.append(("olci", lat, lon)) or [product])
    monkeypatch.setattr(olci, "missing_files", lambda folder, kind="WFR": set() if Path(folder).is_dir() else {"Oa01_reflectance.nc"})
    def olci_download(products, folder):
        for p in products:
            (Path(folder) / p.name).mkdir(parents=True)
            (Path(folder) / p.name / ".complete").write_text("")
    monkeypatch.setattr(olci, "download", olci_download)
    assert validation.fetch(config, SITES, now=now) == ["aeronetvenice_2026-01-01T10-00-00Z"]
    assert asked == [("pace", 45.31, 12.51, "2026-01-01 10:00", config.pace.window_minutes), ("olci", 45.31, 12.51)]
    entry = json.loads((config.data_dir / "done.json").read_text())["aeronetvenice_2026-01-01T10-00-00Z"]
    assert entry["satellites"] == {"time": now, "tries": 1, "new": 2}
    assert validation.fetch(config, SITES, now=now + 3600) == []                    # searched an hour ago: not yet
    assert validation.fetch(config, SITES, now=now + 3 * 86400) == []               # again after days: the files are there, nothing new
    assert json.loads((config.data_dir / "done.json").read_text())["aeronetvenice_2026-01-01T10-00-00Z"]["satellites"]["tries"] == 2
    config.pace, config.olci = PaceConfig(enabled=False), OlciConfig(enabled=False)
    assert validation.fetch(config, SITES, now=now + 9 * 86400) == []               # the configuration enables none: nothing


def test_the_worker_fetches_satellites_at_night(tmp_path):
    import time
    from portal.web.admin import SATELLITES_A_NIGHT, Jobs
    j = Jobs(tmp_path, tmp_path, tmp_path, tmp_path / "logs")
    hour = lambda h: time.mktime((2026, 12, 9, h, 30, 0, 0, 0, -1))  # noqa: E731   (local time)
    assert "satellites_night" in j.due(hour(3)) and "satellites_night" not in j.due(hour(12)) and "satellites_night" not in j.due(hour(1))
    assert j.commands()["satellites_night"][2] == "portal.validation" and j.commands()["satellites_night"][-2:] == ["--satellites", str(SATELLITES_A_NIGHT)]
    (tmp_path / "logs").mkdir()
    (tmp_path / "logs" / "x_satellites_night.log").write_text("")
    assert "satellites_night" not in j.due(time.time())


def test_no_matchups_yet(tmp_path):
    config = config_of(tmp_path)
    config.outputs_root.mkdir(parents=True)
    out = validation.statistics(config, SITES)
    assert out["references"] == {} and out["captures"] == [] and validation.capture_files(config, tmp_path / "reports") == 0


def test_validation_files_over_http(server, tmp_path):
    reports = tmp_path / "reports"                                         # the fixture's reports folder
    (reports / "validation").mkdir()
    (reports / "validation.json").write_text(json.dumps({"references": {}}))
    (reports / "validation" / "venice_2026-12-01T10-00-00Z.json").write_text(json.dumps({"capture": "venice_2026-12-01T10-00-00Z", "matchups": []}))
    assert get(server, "/reports/validation.json")[0] == 200
    status, body, _ = get(server, "/reports/validation/venice_2026-12-01T10-00-00Z.json")
    assert status == 200 and body["capture"] == "venice_2026-12-01T10-00-00Z"
    assert get(server, "/reports/validation/..%2Fvalidation.json")[0] == 404
    assert get(server, "/reports/validation/missing_2026-12-01T10-00-00Z.json")[0] == 404
    (reports / "validation" / "venice_2026-12-01T10-00-00Z.spectra.csv").write_text("a,b\n1,2\n")     # the capture's rows
    (reports / "validation" / "tables").mkdir()
    (reports / "validation" / "tables" / "matchups.csv").write_text("a\n1\n")                          # the whole table
    hyper = reports / "validation" / "report" / "hypernets" / "hyperspectral" / "figures" / "matchups"
    hyper.mkdir(parents=True)
    (hyper / "venice_2026-12-01T10-00-00Z__VEIT.png").write_bytes(b"\x89PNG")                          # a matchup's figure
    for path in ("/reports/validation/venice_2026-12-01T10-00-00Z.spectra.csv", "/reports/validation/tables/matchups.csv",
                 "/reports/validation/report/hypernets/hyperspectral/figures/matchups/venice_2026-12-01T10-00-00Z__VEIT.png"):
        assert get(server, path)[0] == 200, path
    for path in ("/reports/validation/tables/other.csv", "/reports/validation/report/hypernets/hyperspectral/other/x.png",
                 "/reports/validation/report/aeronet_oc/hyperspectral/figures/x.png", "/reports/validation/report/hypernets/hyperspectral/figures/..%2F..%2Findex.json"):
        assert get(server, path)[0] == 404, path


def test_looking_again_asks_aeronet_oc_again(tmp_path, monkeypatch):
    """A capture without a matchup: done.json keeps why (calval's notes), the overview lists it (unmatched), and --fresh
    matches it again with AERONET-OC asked again (use_cache False), even when its files did not change."""
    import hypso_calval.matchups as calval_matchups
    config = config_of(tmp_path)
    config.data_dir.mkdir(parents=True)
    name = "aeronetvenice_2026-12-18T10-00-00Z"
    monkeypatch.setattr(validation, "candidates", lambda config, sites, names=None: {name: (tmp_path, "f.nc:1")})
    asked = []

    def match_capture(folder, config, sites, use_cache=True):
        asked.append(use_cache)
        return {"status": "skipped", "matchups": 0, "notes": {"AAOT": "no AERONET-OC data", "AAOT:f.nc": "site outside the swath"}}
    monkeypatch.setattr(calval_matchups, "match_capture", match_capture)
    assert validation.match(config, SITES) == [name] and asked == [True]
    assert validation.match(config, SITES) == [] and asked == [True]                 # files unchanged: not again
    assert validation.match(config, SITES, [name], fresh=True) == [name] and asked == [True, False]
    looked = validation.looked(config)
    assert looked[name]["notes"] == {"AAOT": "no AERONET-OC data"} and looked[name]["time"]


def test_analysis_report(tmp_path):
    """hypso-analysis' report against each network with pairs, put in place whole, with index.json for the website."""
    config = config_of(tmp_path)
    write_matchups(config.data_dir)
    reports = tmp_path / "reports"
    out = validation.statistics(config, SITES)
    assert validation.analysis(config, reports, out) == ["aeronet_oc", "hypernets"]
    index = json.loads((reports / "validation" / "report" / "aeronet_oc" / "index.json").read_text())
    names = {f["name"] for f in index["figures"]}
    assert {"metrics_by_wavelength", "pooled_scatter", "scatter_ocsmart"} <= names and index["matchups"] == 6
    assert {"metrics_by_band", "summary", "counts", "by_site"} <= set(index["tables"]) and "metrics_by_band.csv" in index["files"]
    assert index["hyperspectral"] is None                                              # only against WATERHYPERNET
    hyper = json.loads((reports / "validation" / "report" / "hypernets" / "index.json").read_text())
    assert "hyperspectral" in hyper and "pairs.csv" not in hyper["files"]                  # WATERHYPERNET's values pair by pair: no file
    assert not any((reports / "validation" / "report" / "hypernets" / name).exists() for name in validation.PAIR_TABLES)
    assert (reports / "validation" / "report" / "aeronet_oc" / "tables" / "pairs.csv").is_file()   # AERONET-OC's stay
    assert all((reports / "validation" / "report" / "aeronet_oc" / "figures" / f"{n}.png").is_file() for n in names)
    assert not list((reports / "validation" / "report").glob(".*"))                    # no part or old folder left
    assert not validation.SATELLITE_FIGURES & names and "satellites" not in index          # the satellites: their own view, once
    assert json.loads((reports / "validation" / "satellites.json").read_text()) == {"sensors": []}   # PACE OCI and OLCI off here
    validation.analysis(config, reports, {**out, "references": {"aeronet_oc": out["references"]["aeronet_oc"]}})
    assert not (reports / "validation" / "report" / "hypernets").exists()               # no pairs any more: its report goes
    validation.analysis(config, reports, {**out, "references": {}})
    assert not (reports / "validation" / "satellites.json").exists()                     # no report, no Satellites view


def test_look_again_action(tmp_path):
    """POST /api/validation/again: admins and the permission insitu; the worker gets an insitu job and matches with --fresh."""
    from portal.common import outbox
    from portal.web.accounts import AccountError
    from portal.web.serve import act_validation_again
    from portal.worker.after import AfterCapture
    root = tmp_path / "root"
    (root / "portal").mkdir(parents=True)
    name = "aeronetvenice_2026-12-18T10-00-00Z"
    notes = []
    h = SimpleNamespace(capture_names=lambda: {name}, gone_for=lambda user: set(), jobs=SimpleNamespace(root=root),
                        accounts=SimpleNamespace(note=lambda *a: notes.append(a)), send_json=lambda data, status=200: (status, data))
    with pytest.raises(AccountError):
        act_validation_again(h, {"captures": [name]}, {"name": "ann", "permissions": ["view"]})
    with pytest.raises(AccountError):
        act_validation_again(h, {"captures": ["other_2026-01-01T00-00-00Z"]}, {"name": "ann", "permissions": ["view", "insitu"]})
    with pytest.raises(AccountError):                                                  # no worker
        act_validation_again(h, {"captures": [name]}, {"name": "ann", "permissions": ["view", "insitu"]})
    outbox.beat(root)
    assert act_validation_again(h, {"captures": [name]}, {"name": "ann", "permissions": ["view", "insitu"]}) == (200, {"ok": True, "captures": 1})
    (job,) = [j for _, j in outbox.waiting(root)]
    assert job["kind"] == "insitu" and job["captures"] == [name] and notes

    ran = []
    after = AfterCapture(root, SimpleNamespace(commands=lambda: {"validation": ["python", "-m", "portal.build.validation"]}, jobs={}), tmp_path / "reports",
                         tmp_path / "catalog", lambda: True, lambda: False)
    after._run = lambda what, cmd, timeout: ran.append(cmd) or 0
    after.insitu([name])
    assert AfterCapture(root, None, tmp_path / "reports", tmp_path / "catalog", lambda: True, lambda: False).again == [name]   # kept for a restart
    after._work([])
    assert ran == [["python", "-m", "portal.build.validation", "--capture", name, "--fresh"]] and after.again == []


def test_satellites_at_their_own_bands(tmp_path):
    """The Satellites view's statistics: HYPSO against PACE OCI and OLCI from the report's tables (summary, ratio per band,
    TOA), only the satellites with pairs, the figure when it is there."""
    t, f = tmp_path / "tables", tmp_path / "figures"
    t.mkdir(), f.mkdir()
    pd.DataFrame({"method": ["ocsmart"], "matchups": [3], "angle_median": [6.5], "angle_q25": [4.0], "angle_q75": [9.0],
                  "ratio_400_500": [0.9], "ratio_500_600": [1.05], "ratio_600_700": [1.3]}).to_csv(t / "hyperspectral_summary.csv", index=False)
    pd.DataFrame({"method": ["ocsmart"] * 2, "wavelength_nm": [442.5, 555.0], "detector": ["blue", "blue"], "band_number": [10, 50],
                  "n": [3, 3], "ratio": [0.91, 1.04], "q25": [0.8, 0.95], "q75": [1.1, 1.2], "mdsa": [None, None]}).to_csv(t / "hyperspectral_ratios.csv", index=False)
    (t / "toa_hyperspectral_ratios.csv").write_text("method,wavelength_nm,detector,band_number,n,ratio,q25,q75,mdsa,geometry\n")
    (t / "bands_s3a_olci_ratios.csv").write_text("method,wavelength_nm,detector,band_number,n,ratio,q25,q75,mdsa\n")   # no pairs
    (f / "hyperspectral_pace.png").write_bytes(b"png")
    (sat,) = validation.satellites(tmp_path)
    assert sat["sensor"] == "pace_oci" and sat["name"] == "PACE OCI" and sat["figure"] == "hyperspectral_pace"
    assert sat["summary"][0]["angle_median"] == 6.5 and [r["wavelength_nm"] for r in sat["ratios"]] == [442.5, 555.0] and sat["toa"] == []


def test_satellite_view_from_the_report_pairs(tmp_path):
    """satellites.json: per satellite its bands, its matchups in time order, the satellite's Rrs and each method's at every
    band (the report's pair tables: sat is HYPSO, ref the satellite), from the first network's report that has them;
    the report's statistics, figure and filters; never an in-situ value."""
    root = tmp_path / "report"
    aoc, hyper = root / "aeronet_oc", root / "hypernets"
    for folder in (aoc / "tables", aoc / "figures", hyper / "tables"):
        folder.mkdir(parents=True)
    pd.DataFrame({"matchup_id": ["b__AAOT", "b__AAOT", "a__VEIT", "a__VEIT", "a__VEIT"], "capture": ["b", "b", "a", "a", "a"], "site": ["AAOT", "AAOT", "VEIT", "VEIT", "VEIT"],
                  "method": ["ocsmart", "ocsmart", "toybox", "ocsmart", "ocsmart"], "detector": ["blue"] * 5, "band_number": [1, 2, 1, 1, 2],
                  "wavelength_nm": [442.5, 560.0, 442.5, 442.5, 560.0], "sat": [0.004, 0.003, 0.0055, 0.005, 0.0045], "ref": [0.0041, 0.0029, 0.0052, 0.0052, 0.0044],
                  "dt_min": [-20.0, -20.0, 35.5, 35.5, 35.5]}).to_csv(aoc / "tables" / "bands_s3a_olci_pairs.csv", index=False)
    (aoc / "tables" / "hyperspectral_pairs.csv").write_text("matchup_id,capture,site,method,detector,band_number,wavelength_nm,sat,ref,dt_min\n")   # none from this report
    pd.DataFrame({"matchup_id": ["a__VEIT"], "capture": ["a"], "site": ["VEIT"], "method": ["toybox"], "detector": ["blue"], "band_number": [53],
                  "wavelength_nm": [439.828], "sat": [0.006], "ref": [0.005], "dt_min": [5.0]}).to_csv(hyper / "tables" / "hyperspectral_pairs.csv", index=False)
    pd.DataFrame({"method": ["ocsmart"], "wavelength_nm": [442.5], "detector": ["blue"], "band_number": [1], "n": [2], "ratio": [0.97], "q25": [0.96], "q75": [0.98], "mdsa": [3.0]}).to_csv(aoc / "tables" / "bands_s3a_olci_ratios.csv", index=False)
    pd.DataFrame({"method": ["toybox"], "wavelength_nm": [439.828], "detector": ["blue"], "band_number": [53], "n": [1], "ratio": [1.2], "q25": [1.2], "q75": [1.2], "mdsa": [20.0]}).to_csv(hyper / "tables" / "hyperspectral_ratios.csv", index=False)
    (aoc / "figures" / "bands_s3a_olci.png").write_bytes(b"png")
    (aoc / "figures" / "bands_s3a_olci.txt").write_text("HYPSO-2 against Sentinel-3A OLCI. Dataset portal")
    (aoc / "index.json").write_text(json.dumps({"made": "2026-12-27T10:00:00Z", "code": "abc1234", "filters": {"satellite_cv_max": 0.15, "satellite_min_percent_valid": 50.0}}))
    overview = {"references": {"aeronet_oc": {"methods": ["toybox", "ocsmart"], "pairs": [["b__AAOT", "b", "AAOT", "2026-02-01T10:00:00", "ocsmart", 443, 0.004, 0.004, ""]]},
                               "hypernets": {"methods": ["toybox", "ocsmart"], "pairs": [["a__VEIT", "a", "VEIT", "2026-01-01T10:00:00", "ocsmart", 443, 0.005, 0.005, ""]]}}}
    pace, olci = validation.satellite_view(root, overview)["sensors"]
    assert olci["sensor"] == "s3a_olci" and olci["report"] == "aeronet_oc" and olci["bands"] == [442.5, 560.0] and olci["methods"] == ["toybox", "ocsmart"]
    assert olci["matchups"] == [["a__VEIT", "a", "VEIT", "2026-01-01T10:00:00", 35.5], ["b__AAOT", "b", "AAOT", "2026-02-01T10:00:00", -20.0]]   # in time order
    assert olci["satellite"] == [[0.0052, 0.0044], [0.0041, 0.0029]]                     # ref: the satellite
    assert olci["hypso"] == {"toybox": [[0.0055, None], None], "ocsmart": [[0.005, 0.0045], [0.004, 0.003]]}   # sat: HYPSO; no matchup, no row
    assert olci["ratios"][0]["ratio"] == 0.97 and olci["filters"]["satellite_cv_max"] == 0.15 and olci["made"] == "2026-12-27T10:00:00Z" and olci["code"] == "abc1234"
    assert [f["name"] for f in olci["figures"]] == ["bands_s3a_olci"] and olci["figures"][0]["caption"].startswith("HYPSO-2 against")
    assert pace["report"] == "hypernets" and pace["bands"] == [439.828] and pace["hypso"] == {"toybox": [[0.006]]} and pace["satellite"] == [[0.005]] and pace["figures"] == []
    assert "AERONET-OC" not in json.dumps(olci) and not any(k in olci for k in ("ref", "in_situ"))


def test_waterhypernet_part_is_made_afresh_and_only_compares_hypso(tmp_path, monkeypatch):
    """The WATERHYPERNET part holds HYPSO against WATERHYPERNET only (2026-12-26): nothing an earlier build left in the folder
    (such as the old WATERHYPERNET against AERONET-OC figure) stays, and that figure is never listed."""
    from hypso_calval_analysis import hypernets
    part = tmp_path / "part"
    stale = part / "hyperspectral" / "figures" / "old.png"
    stale.parent.mkdir(parents=True)
    stale.write_bytes(b"old")

    def make_all(tables, out, window, name=None):
        assert not stale.exists()                                         # emptied before it is made
        (out / "figures" / "matchups").mkdir(parents=True)
        (out / "tables").mkdir()
        for name in ("ratio_vs_wavelength", "hypernets_vs_aeronet"):
            (out / "figures" / f"{name}.png").write_bytes(b"png")
        (out / "tables" / "metrics_hyperspectral.csv").write_text("")
        return [out]
    monkeypatch.setattr(hypernets, "make_all", make_all)
    monkeypatch.setattr(validation, "png_inches", lambda f: 7.0)
    out = validation.hyperspectral(SimpleNamespace(tables_dir=tmp_path / "tables"), part)
    assert [f["name"] for f in out["figures"]] == ["ratio_vs_wavelength"]


def test_each_hypso_satellite_is_validated_on_its_own(tmp_path, monkeypatch):
    """HYPSO-1 and HYPSO-2 are never pooled (the user, 2026-12-30): HYPSO-2's overview, report and Satellites view where
    they were, HYPSO-1's the same in validation/hypso1/; both list the satellites with matchups for the page's choice. A
    capture's own file stays in validation/. Without HYPSO-1 matchups its folder goes."""
    import shutil
    config = config_of(tmp_path)
    write_matchups(config.data_dir, hypso1=(1, 3))
    monkeypatch.setattr(validation, "load", lambda path=None: (config, SITES))
    monkeypatch.setattr(validation, "match", lambda *a, **k: ["changed"])
    monkeypatch.setattr(validation, "N_BOOT", 50)
    reports = tmp_path / "reports"
    validation.update(reports)
    h2 = json.loads((reports / "validation.json").read_text())
    h1 = json.loads((reports / "validation" / "hypso1" / "validation.json").read_text())
    caps = sorted({p.name for p in (config.data_dir / "matchups").glob("*/*/*")})
    assert (h2["hypso"], h1["hypso"]) == ("HYPSO-2", "HYPSO-1")
    assert h1["captures"] == [caps[1], caps[3]] and h2["captures"] == [caps[0], caps[2], caps[4], caps[5]]
    assert {p[1] for p in h1["references"]["aeronet_oc"]["pairs"]} == {caps[1], caps[3]} and "hypernets" not in h1["references"]
    assert caps[1] not in {p[1] for r in h2["references"].values() for p in r["pairs"]}
    assert h2["hypso_satellites"] == h1["hypso_satellites"] == [{"satellite": "HYPSO-2", "folder": "", "matchups": 5},
                                                                {"satellite": "HYPSO-1", "folder": "hypso1", "matchups": 2}]
    index = json.loads((reports / "validation" / "hypso1" / "report" / "aeronet_oc" / "index.json").read_text())
    assert index["hypso"] == "HYPSO-1" and index["matchups"] == 2 and not (reports / "validation" / "hypso1" / "report" / "hypernets").exists()
    assert json.loads((reports / "validation" / "report" / "aeronet_oc" / "index.json").read_text())["matchups"] == 4
    assert (reports / "validation" / f"{caps[1]}.json").is_file() and (reports / "validation" / f"{caps[0]}.json").is_file()
    for i in (1, 3):                                       # no HYPSO-1 capture matched any more
        shutil.rmtree(next((config.data_dir / "matchups").glob(f"*/*/{caps[i]}")))
    validation.update(reports, force=True)
    assert not (reports / "validation" / "hypso1").exists()
    assert json.loads((reports / "validation.json").read_text())["hypso_satellites"] == [{"satellite": "HYPSO-2", "folder": "", "matchups": 5}]


def test_hypso1_validation_files_over_http(server, tmp_path):
    """HYPSO-1's overview, report and Satellites view in reports/validation/hypso1/; the captures' files and the whole
    table only in reports/validation/."""
    one = tmp_path / "reports" / "validation" / "hypso1"
    (one / "report" / "aeronet_oc" / "figures").mkdir(parents=True)
    (one / "tables").mkdir()
    (one / "validation.json").write_text(json.dumps({"hypso": "HYPSO-1", "references": {}}))
    (one / "satellites.json").write_text(json.dumps({"sensors": []}))
    (one / "report" / "aeronet_oc" / "index.json").write_text("{}")
    (one / "report" / "aeronet_oc" / "figures" / "scatter.png").write_bytes(b"\x89PNG")
    (one / "tables" / "matchups.csv").write_text("a\n1\n")
    status, body, _ = get(server, "/reports/validation/hypso1/validation.json")
    assert status == 200 and body["hypso"] == "HYPSO-1"
    for path in ("/reports/validation/hypso1/satellites.json", "/reports/validation/hypso1/report/aeronet_oc/index.json",
                 "/reports/validation/hypso1/report/aeronet_oc/figures/scatter.png"):
        assert get(server, path)[0] == 200, path
    for path in ("/reports/validation/hypso1/tables/matchups.csv", "/reports/validation/hypso3/validation.json",
                 "/reports/validation/hypso1/hypso1/validation.json", "/reports/validation/hypso1/..%2F..%2Fvalidation.json"):
        assert get(server, path)[0] == 404, path
