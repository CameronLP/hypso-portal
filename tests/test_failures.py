import json

from portal.common import failures
from portal.web import logs

from test_runs import ASK, made  # noqa: F401  (the fixture)


def capture(folder, steps, sza=None, platform="HYPSO-2", log=""):
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "state.json").write_text(json.dumps(steps))
    if sza is not None:
        (folder / "capture.json").write_text(json.dumps({"properties": {"platform": platform, "hypso:solar_zenith": sza}}))
    if log:
        (folder / "capture.log").write_text(log)
    return folder


def test_the_known_failures_in_plain_words(tmp_path):
    e = failures.explain
    assert e("fetch", "FileNotFoundError: no L1A on the server: http://x/y-l1a.nc")["again"] is True
    x = e("l2a.polymer", "ACRunError: polymer subprocess failed (exit 1): KeyError: \"not all values found in index 'bands'\"", satellite="HYPSO-1")
    assert x["short"] == "not for HYPSO-1 yet" and x["again"] is False and x["name"] == "POLYMER"
    x = e("l2a.ocsmart", "ACRunError: ocsmart subprocess failed (exit 1): no structured error reported", sza=78.4)
    assert "solar zenith 78°" in x["reason"] and x["short"] == "sun too low" and x["again"] is False
    assert e("l2a.ocsmart", "ACRunError: ocsmart subprocess failed (exit 1): no structured error reported", sza=40)["short"] == "no usable pixel"
    log = "OC-SMART: FileNotFoundError: [Errno 2] No such file or directory: '/x/OC-SMART/anc/GMAO_IT.20250712T230000.MET.NRT.nc'"
    x = e("l2a.ocsmart", "ACRunError: ocsmart subprocess failed (exit 1): no structured error reported", sza=40, log=log)
    assert x["short"] == "weather data download failed" and x["again"] is True
    assert e("l2a.acolite", "RuntimeError: expected one ACOLITE *_L2W.nc in /a/b, found 0", sza=40)["short"] == "no clear water"
    assert e("l2a.polymer.unmasked", "AssertionError: Error: no valid product was found for 2026-11-19 (offline=False)")["again"] is True
    assert e("l2a.polymer.unmasked", "x")["name"] == "POLYMER (unmasked)"
    assert e("l1c", "ValueError: no coordinates: none given and direct georeferencing failed")["short"] == "no position (no indirect georeferencing)"
    assert e("l1c", "OSError: [Errno 28] No space left on device")["short"] == "disk full"
    x = e("l2a.dps", "ZeroDivisionError: oops\nmore")
    assert x["reason"] == "DPS stopped with an error." and x["again"] is None and x["raw"] == "ZeroDivisionError: oops"


def test_no_position_retry_depends_on_the_capture_age():
    e, off = failures.explain, "ValueError: no coordinates: no indirect georeferencing, and the ADCS telemetry points off the Earth"
    recent, old = e("record", off, age=5), e("record", off, age=630)
    assert recent["again"] is True and recent["short"] == "no position (no indirect georeferencing)"
    assert old["again"] is None and "630 days old" in old["reason"] and "attitude data point off the Earth" in old["reason"]
    assert e("l1c", "ValueError: no coordinates: none given and direct georeferencing failed")["again"] is None      # age not known
    assert failures.age_days("a_2025-03-21T13-47-48Z", failures.datetime(2025, 3, 31, 13, 47, 48, tzinfo=failures.timezone.utc)) == 10
    assert failures.age_days("no-time") is None


def test_an_old_format_l1a_is_not_worth_retrying():
    x = failures.explain("record", "KeyError: \"No variable named 'wavelengths'. Variables on the dataset include ['rad_matrix', 'spec_coeffs']\"", satellite="HYPSO-1")
    assert x["short"] == "old L1A format" and x["again"] is False and x["reason"].startswith("The HYPSO-1 L1A file")
    y = failures.explain("record", "KeyError: 'Could not find node at metadata/corrections'")
    assert y["short"] == "incomplete L1A" and y["again"] is None and "metadata/corrections" in y["reason"]


def test_a_capture_follow_on_steps_left_out(tmp_path):
    f = capture(tmp_path / "a_2025-01-01T00-00-00Z", {"fetch": {"status": "done"}, "l1c": {"status": "failed", "error": "ValueError: no coordinates: none given and direct georeferencing failed"},
                                                       "images": {"status": "failed", "error": "FileNotFoundError: a: no L1C to make images from"}, "record": {"status": "failed", "error": "FileNotFoundError: a: no L1C to make a record from"}})
    assert [x["step"] for x in failures.of_capture(f)] == ["l1c"]
    g = capture(tmp_path / "b_2025-01-01T00-00-00Z", {"l2a.ocsmart": {"status": "failed", "error": "no structured error reported"}, "l2a.polymer": {"status": "done"}}, sza=81.2)
    (x,) = failures.of_capture(g)
    assert x["short"] == "sun too low"
    assert failures.of_capture(capture(tmp_path / "c_2025-01-01T00-00-00Z", {"l1c": {"status": "done"}})) == []
    assert failures.summary({"a": failures.of_capture(f), "b": [x], "c": [x]}) == "OC-SMART: sun too low (2); L1C (calibration and georeferencing): no position (no indirect georeferencing) (1)"


def test_request_told_why_and_raw_only_for_staff(made):  # noqa: F811
    runs, accounts, who, root = made
    r = accounts.add_request(who("ann"), "processing", ASK)
    accounts.decide(who("pat"), r, True, "")
    request, _ = accounts.claim_start(who("boss"), r, "queue")
    runs.start(request, "queue")
    capture(root / "library/captures/venice_2025-03-04T10-38-05Z", {"fetch": {"status": "done"}, "record": {"status": "done"}, "finished": {"status": "done"}})
    capture(root / "library/captures/oslo_2025-03-05T10-38-05Z", {"fetch": {"status": "done"}, "l2a.ocsmart": {"status": "failed", "error": "no structured error reported"}}, sza=80, platform="HYPSO-2")
    (root / f"requests/{r}/state").write_text("failed\n")
    runs.follow()
    got = accounts.request(r)
    assert got["status"] == "partial" and "Why: OC-SMART: sun too low (1)" in accounts.inbox(who("ann"))[0]["text"]
    (own,) = [x for x in runs.with_progress([got])]
    (step,) = own["failures"]["oslo_2025-03-05T10-38-05Z"]
    assert step["short"] == "sun too low" and "raw" not in step
    assert "raw" in runs.with_progress([got], raw=True)[0]["failures"]["oslo_2025-03-05T10-38-05Z"][0]
    rows = [x for x in logs.steps(root) if x["status"] == "failed"]
    assert rows[0]["why"].startswith("The sun was too low") and rows[0]["again"] is False and rows[0]["profile"] == ""
