"""The library reprocess (portal.web.reprocess): plan, start, progress, stop."""
import json
import time

import pytest

from portal.common import outbox
from portal.web.accounts import AccountError
from portal.web.reprocess import FALLBACK_SECONDS, Reprocess

STD = {"status": "done", "seconds": 80, "settings": {"release": "V3.1", "coeff_type": "abs"}}


def capture(root, name, steps, sat="HYPSO-2"):
    folder = root / "library/captures" / name[-20:-16] / f"{name[-20:-16]}_{name[-15:-13]}" / name
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "state.json").write_text(json.dumps(steps))
    (folder / "capture.json").write_text(json.dumps({"properties": {"platform": sat}}))
    return folder


@pytest.fixture
def made(tmp_path):
    tree, root = tmp_path / "tree", tmp_path / "root"
    (tree / "profiles").mkdir(parents=True)
    for f in ("run_reprocess.sh", "queue.sh", "profiles/standard.yaml"):
        (tree / f).write_text("")
    root.mkdir()
    outbox.beat(root)
    calls = []
    capture(root, "venice_2026-03-04T10-38-05Z", {"l1c": STD, "l2a.ocsmart": {**STD, "seconds": 150, "settings": {"release": "V3.1v2spec"}}, "finished": {"status": "done"}})
    capture(root, "oslo_2026-03-05T10-38-05Z", {"l1c": STD, "l2a.machi": {**STD, "seconds": 20}})
    capture(root, "fetched_2026-03-06T10-38-05Z", {"fetch": {"status": "done"}})               # nothing to redo
    return Reprocess(tree, root, lambda action, job: calls.append((action, job))), root, calls


def test_plan_start_progress_stop(made):
    rp, root, calls = made
    plan = rp.plan()
    assert plan["library"] == 3 and plan["captures"] == ["oslo_2026-03-05T10-38-05Z HYPSO-2", "venice_2026-03-04T10-38-05Z HYPSO-2"]
    assert rp.hours(plan, 1) > rp.hours(plan, 4) >= plan["ocsmart_seconds"] / 3600
    with pytest.raises(AccountError, match="workers"):
        rp.start("boss", 9)
    n = rp.start("boss", 2)
    folder = root / "reprocess" / str(n)
    assert "redo_before" in (folder / "workflow.yaml").read_text() and "workers: 2" in (folder / "workflow.yaml").read_text()
    job, = (root / "queue").glob("z_*_reprocess-1.job")
    assert job.read_text().split() == ["reprocess-1", "0"]
    with pytest.raises(AccountError, match="not finished"):
        rp.start("boss", 1)
    s = rp.status()
    assert (s["state"], s["done"], s["total"], s["eta"]) == ("waiting", 0, 2, None)
    time.sleep(1.1)                                                                         # a capture finished after the start
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    capture(root, "oslo_2026-03-05T10-38-05Z", {"l1c": {**STD, "time_utc": now}, "l2a.machi": {"status": "failed", "time_utc": now, "error": "boom"},
                                                 "finished": {"status": "done", "time_utc": now}})
    rp.cached.clear()
    s = rp.status()
    assert (s["done"], s["failed"], s["left"]) == (1, 1, 1) and s["rate_all"] > 0 and s["eta"] and s["failures"][0]["capture"].startswith("oslo")
    rp.stop(n, "boss")
    assert calls == [("clear", job.name)] and rp.state(n) == "cancelled"
    with pytest.raises(AccountError):
        rp.stop(n, "boss")


def test_running_one_is_removed(made):
    rp, root, calls = made
    n = rp.start("boss", 1)
    job = rp.job(n)
    (root / "queue" / ".current").write_text(job + "\n")
    (rp.folder(n) / "state").write_text("running\n")
    rp.stop(n, "boss")
    assert calls == [("remove", job)] and (rp.folder(n) / "cancel").is_file()


def test_levels_and_corrections(made):
    rp, root, calls = made
    assert rp.plan()["found"] == {"ocsmart": 1, "machi": 1}
    l1c = rp.plan("L1C")
    assert len(l1c["captures"]) == 2 and l1c["ocsmart_seconds"] == 0 and l1c["seconds"] == 2 * FALLBACK_SECONDS["l1c"]
    only = rp.plan("L2A", ["ocsmart"])                                  # its L1C is V3.1v2spec: venice's V3.1 L1C is left
    assert only["captures"] == ["venice_2026-03-04T10-38-05Z HYPSO-2"] and only["seconds"] == FALLBACK_SECONDS["ocsmart"]
    with pytest.raises(AccountError, match="up_to"):
        rp.plan("L3")
    with pytest.raises(AccountError, match="corrections"):
        rp.plan("L2", ["polymer"])
    n = rp.start("boss", 1, "L2A", ["ocsmart"])
    text = (rp.folder(n) / "workflow.yaml").read_text()
    assert "  up_to: L2A\n  only_methods: [ocsmart]\n" in text
    s = rp.status()
    assert (s["up_to"], s["methods"], s["total"]) == ("L2A", ["ocsmart"], 1)
    rp.stop(n, "boss")
    n = rp.start("boss", 1, "L1C", ["ocsmart"])                          # L1C: every L1C, the corrections do not count
    assert "only_methods" not in (rp.folder(n) / "workflow.yaml").read_text() and rp.status()["methods"] is None


def test_georeferencing(made):
    rp, root, calls = made
    with pytest.raises(AccountError, match="georeferencing"):
        rp.start("boss", 1, "L2", None, "gcp")
    n = rp.start("boss", 1, "L1C", None, "direct")
    assert "  up_to: L1C\n  georeferencing: direct\n" in (rp.folder(n) / "workflow.yaml").read_text()
    assert rp.status()["georeferencing"] == "direct"
    rp.stop(n, "boss")
    n = rp.start("boss", 1)
    assert "  georeferencing:" not in (rp.folder(n) / "workflow.yaml").read_text() and rp.status()["georeferencing"] is None   # the library's default


def test_narrowed_to_a_dataset_a_day_or_older_versions(made):
    """TODO 171: only some captures, only what was made before a day, only corrections of an older version."""
    rp, root, _ = made
    capture(root, "venice_2026-03-04T10-38-05Z", {"l1c": {**STD, "time_utc": "2026-12-01T00:00:00Z"}, "l2a.ocsmart": {**STD, "time_utc": "2026-12-01T00:00:00Z", "settings": {"release": "V3.1v2spec"}}})
    capture(root, "oslo_2026-03-05T10-38-05Z", {"l1c": {**STD, "time_utc": "2026-12-15T00:00:00Z"}, "l2a.machi": {**STD, "time_utc": "2026-12-15T00:00:00Z"}})
    capture(root, "bergen_2026-03-07T10-38-05Z", {"l1c": {**STD, "time_utc": "2026-12-16T00:00:00Z"}, "l2a.machi": {**STD, "time_utc": "2026-12-16T00:00:00Z"}})
    (root / "reports").mkdir()
    (root / "reports" / "provenance.json").write_text(json.dumps({"captures": {"oslo_2026-03-05T10-38-05Z": {"values": {"machi": ["hypso 1"]}},
                                                                               "bergen_2026-03-07T10-38-05Z": {"values": {"machi": ["hypso 2"]}},
                                                                               "venice_2026-03-04T10-38-05Z": {"values": {"ocsmart": ["3.1"]}}}}))
    rp.scanned = None
    names = lambda plan: [c.split()[0][:5] for c in plan["captures"]]  # noqa: E731
    assert names(rp.plan(which={"names": ["oslo_2026-03-05T10-38-05Z"]})) == ["oslo_"]
    assert names(rp.plan(which={"before": "2026-12-10"})) == ["venic"]
    plan = rp.plan(which={"older": True})
    assert names(plan) == ["oslo_"] and plan["newest"] == {"machi": "hypso 2", "ocsmart": "3.1"}
    with pytest.raises(AccountError):
        rp.plan(which={"before": "yesterday"})
    n = rp.start("boss", 1, which={"older": True, "scope": "the library"})
    assert (root / "reprocess" / str(n) / "captures.txt").read_text().split()[0].startswith("oslo") and rp.status(n)["which"]["older"]
