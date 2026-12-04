import json

from portal.build import server_places


def test_fetch_asks_only_new_and_writes_places(tmp_path):
    (tmp_path / "server_captures.json").write_text(json.dumps({"captures": {"HYPSO-2": ["a_2025-01-01T00-00-00Z", "b_2025-02-01T00-00-00Z", "c_2025-03-01T00-00-00Z"]}}))
    asked, slept = [], []
    def get(url, most):
        asked.append(url)
        if "/c/" in url:
            raise OSError("404")
        return json.dumps({"target_latitude": 59.5, "target_longitude": 190.0, "timestamp_acquired_string": "2025-01-01 10:00:00+0000"}).encode()
    assert server_places.fetch(tmp_path, "HYPSO-2", 30, get=get, sleep=slept.append) == (3, 2)
    assert slept == [2.0, 2.0]
    assert server_places.fetch(tmp_path, "HYPSO-2", 30, get=get, sleep=slept.append) == (0, 0) and len(asked) == 3   # kept, and the missing one not again
    assert server_places.write(tmp_path) == 2
    places = json.loads((tmp_path / "server_places.json").read_text())["captures"]["HYPSO-2"]
    assert places["a_2025-01-01T00-00-00Z"] == [59.5, -170.0, "2025-01-01T10:00:00Z"]


def test_jobs_due_only_when_set(tmp_path):
    from portal.web.admin import Jobs
    j = Jobs(tmp_path, tmp_path, tmp_path, tmp_path / "logs")
    assert j.due() == ["layout"]                                  # the daily check of the folders: never done yet
    (tmp_path / "layout.json").write_text("{}")
    assert j.due() == []                                          # fetches: by hand at first
    j.setting = lambda k: {"fetch_every_2": 24, "fetch_rate_2": 12}.get(k, 0)
    assert j.due() == ["places_2"]
    assert j.commands()["places_2"][-4:] == ["--satellite", "HYPSO-2", "--per-minute", "12"]
    (tmp_path / "logs").mkdir(); (tmp_path / "logs" / "20260101T000000_places_2.log").write_text("")
    assert j.due() == []                                          # just ran


def test_prune_audit(tmp_path):
    from portal.web.accounts import Accounts
    t = [1_000_000.0]
    a = Accounts(tmp_path / "a.sqlite", clock=lambda: t[0])
    a.note("x", "old", "")
    t[0] += 40 * 86400
    a.note("x", "new", "")
    assert a.prune("admin", 30) == 1 and [e["action"] for e in a.audit()] == ["new"]


def test_datasets_shown_to_admins_first(tmp_path):
    from portal.web.accounts import Accounts
    a = Accounts(tmp_path / "a.sqlite")
    a.invite("boss", "admin")
    first = a.datasets_shown({"aeronet_oc": "internal", "snr": "admins"})
    assert first == {"aeronet_oc": True, "snr": False}                   # existing shown, marked admins hidden
    assert a.datasets_shown({"aeronet_oc": "", "snr": "", "new": ""})["new"] is False     # later ones: admins only
    admin = {"name": "boss", "role": "admin"}
    assert a.hidden_datasets(admin, {"snr": "", "new": ""}) == set()
    assert a.hidden_datasets(None, {"aeronet_oc": "", "snr": "", "new": ""}) == {"snr", "new"}
    a.manage(admin, "dataset_shown", {"dataset": "new", "shown": True})
    assert a.hidden_datasets({"name": "x", "role": "viewer"}, {"aeronet_oc": "", "snr": "", "new": ""}) == {"snr"}


def test_without_hidden():
    from portal.web.serve import without_hidden
    caps = {"captures": [{"name": "a", "datasets": [{"dataset": "x"}]}, {"name": "b", "datasets": [{"dataset": "x"}, {"dataset": "h"}]},
                         {"name": "c", "datasets": [{"dataset": "h"}]}]}
    out = without_hidden("captures.json", caps, {"h"}, {"c"})
    assert [c["name"] for c in out["captures"]] == ["a", "b"] and out["captures"][1]["datasets"] == [{"dataset": "x"}]
    assert without_hidden("facts.json", {"captures": {"a": 1, "c": 2}}, {"h"}, {"c"}) == {"captures": {"a": 1}}
    assert without_hidden("available.json", ["x/a", "h/c"], {"h"}, {"c"}) == ["x/a"]
