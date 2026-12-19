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


def write_matchups(root: Path, n: int = 6, gains=None) -> None:
    """n captures at site AAOT (AERONET-OC) and the first at VEIT (WATERHYPERNET), in calval's per-capture CSVs."""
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
            m.append({**base, "source": network, "window": "", "ac_method": "", "release": "", "time_diff_min": 5.0 * (i + 1), "mean_solar_zenith": 40.0, "rrs_geometry": "nadir"})
            s += [{**base, "source": network, "window": "", "ac_method": "", "release": "", "grid": "aeronet", "product": "rrs", "wavelength_nm": float(b), "mean": v}
                  for b, v in ref.items()]
            for method, gain in gains.items():
                row = {**base, "source": "hypso", "window": "calval", "ac_method": method, "release": "v31v2spec" if method == "ocsmart" else "v31"}
                m.append({**row, "time_diff_min": 0.0, "cv_median": 0.05, "percent_valid": 100.0, "passes_quality": True, "rrs_geometry": "nadir"})
                s += [{**row, "grid": "aeronet", "product": "rrs", "wavelength_nm": float(b), "mean": gain * v} for b, v in ref.items()]
                s += [{**row, "grid": "native", "product": "rrs", "wavelength_nm": w, "mean": 0.003} for w in (400.0, 500.0, 600.0)]
        pd.DataFrame(m).to_csv(folder / "matchups.csv", index=False)
        pd.DataFrame(s).to_csv(folder / "spectra.csv", index=False)


def config_of(tmp_path):
    data = tmp_path / "data"
    return SimpleNamespace(data_dir=data, outputs_root=data / "matchups", tables_dir=data / "tables", matchups=MatchupConfig(box_size=3),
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
    assert validation.capture_files(config, reports) == 6
    first = json.loads((reports / "validation" / "aeronetvenice_2026-01-01T10-00-00Z.json").read_text())
    assert [x["site"] for x in first["matchups"]] == ["AAOT", "VEIT"]
    sources = {s["method"]: s for s in first["matchups"][0]["sources"]}
    assert set(sources) == {"aeronet_oc", "ocsmart", "toybox"} and len(sources["ocsmart"]["aeronet"]) == len(BANDS) and len(sources["ocsmart"]["native"]) == 3
    assert sources["toybox"]["percent_valid"] == 100 and sources["aeronet_oc"]["time_diff_min"] == 5

    (reports / "validation" / "gone_2020-01-01T00-00-00Z.json").write_text("{}")            # no longer in the table: removed
    validation.capture_files(config, reports)
    assert not (reports / "validation" / "gone_2020-01-01T00-00-00Z.json").exists()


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
