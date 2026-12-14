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
    assert len(asked) == 5 and slept == [2.0] * 4                 # 3 metas, the 2 folders found listed; each request in its turn
    assert server_places.fetch(tmp_path, "HYPSO-2", 30, get=get, sleep=slept.append) == (0, 0) and len(asked) == 5   # kept, and the missing one not again
    assert server_places.write(tmp_path) == 2
    places = json.loads((tmp_path / "server_places.json").read_text())["captures"]["HYPSO-2"]
    assert places["a_2025-01-01T00-00-00Z"] == [59.5, -170.0, "2025-01-01T10:00:00Z", {"ig": 0, "slc": 0, "gcp": 0, "rgbc": 0, "l1a": 0, "bip": 0}]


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
    assert a.hidden_datasets({"name": "x", "role": "view"}, {"aeronet_oc": "", "snr": "", "new": ""}) == {"snr"}


def test_without_hidden():
    from portal.web.serve import without_hidden
    caps = {"captures": [{"name": "a", "datasets": [{"dataset": "x"}]}, {"name": "b", "datasets": [{"dataset": "x"}, {"dataset": "h"}]},
                         {"name": "c", "datasets": [{"dataset": "h"}]}]}
    out = without_hidden("captures.json", caps, {"h"}, {"c"})
    assert [c["name"] for c in out["captures"]] == ["a", "b"] and out["captures"][1]["datasets"] == [{"dataset": "x"}]
    assert without_hidden("facts.json", {"captures": {"a": 1, "c": 2}}, {"h"}, {"c"}) == {"captures": {"a": 1}}
    assert without_hidden("available.json", ["x/a", "h/c"], {"h"}, {"c"}) == ["x/a"]


def test_more_facts_and_old_files_asked_again(tmp_path):
    names = ["a_2025-01-01T00-00-00Z", "b_2025-02-01T00-00-00Z"]
    (tmp_path / "server_captures.json").write_text(json.dumps({"captures": {"HYPSO-2": names}}))
    kept = tmp_path / "server_previews" / "HYPSO-2"; kept.mkdir(parents=True)
    for n in names:                                               # kept before the more keys
        (kept / f"{n}.json").write_text(json.dumps({"target_latitude": 1.0, "target_longitude": 2.0, "timestamp_acquired_string": "2025-01-01 10:00:00+0000"}))
    def get(url, most):
        if "/b/" in url:
            raise OSError("down")
        return json.dumps({"target_latitude": 1.0, "target_longitude": 2.0, "timestamp_acquired_string": "2025-01-01 10:00:00+0000", "solar_zenith_angle": 45.53,
                           "exposure": 20.154, "lines": 598, "byte_size_compressed_cube": 66839552, "gsd_along": "nan", "georeferencing": "direct"}).encode()
    assert server_places.fetch(tmp_path, "HYPSO-2", 600, get=get, sleep=lambda s: None) == (2, 2)   # b failed but its old file stays
    assert not (kept / "b_2025-02-01T00-00-00Z.json.missing").exists()
    assert server_places.fetch(tmp_path, "HYPSO-2", 600, get=get, sleep=lambda s: None) == (1, 1)   # only b again
    server_places.write(tmp_path)
    places = json.loads((tmp_path / "server_places.json").read_text())["captures"]["HYPSO-2"]
    assert places[names[0]] == [1.0, 2.0, "2025-01-01T10:00:00Z", {"sza": 45.5, "exp": 20.15, "lines": 598, "mb": 67, "geo": "direct",
                                                                   "ig": 0, "slc": 0, "gcp": 0, "rgbc": 0, "l1a": 0, "bip": 0}]
    assert places[names[1]] == [1.0, 2.0, "2025-01-01T10:00:00Z"]


def test_listings_show_indirect_georeferencing_and_young_captures_listed_again(tmp_path):
    name, older = "venice_2026-12-01T10-00-00Z", "venice_2026-01-01T10-00-00Z"
    (tmp_path / "server_captures.json").write_text(json.dumps({"captures": {"HYPSO-2": [name, older]}}))
    indirect = {"now": False}
    meta = {"target_latitude": 45.0, "target_longitude": 12.0, "latitude": 45.1, "longitude": 12.0, "timestamp_acquired_string": "2026-12-01 10:00:00+0000",
            "cloud_pixels_percentage": 14.37, "star_tracker_blinded_percentage": 0.0, "pointing_off_earth": False, "flags": []}
    def get(url, most):
        if url.endswith("-meta.json"):
            return json.dumps(meta).encode()
        if url.endswith("/processing-temp/"):
            files = ["gcp.points", "sea-land-cloud.labels"] + (["latitudes_indirectgeoref.dat"] if indirect["now"] else [])
        else:
            n = url.rstrip("/").rsplit("/", 1)[1]
            files = [f"{n}-l1a.nc", f"{n}.bip", "processing-temp/"]
        return "".join(f'<a href="{f}">{f}</a>' for f in files + ["?C=M", "/up"]).encode()
    day = 1796200000.0                                            # 2026-12-02
    assert server_places.fetch(tmp_path, "HYPSO-2", 600, get=get, sleep=lambda s: None, now=lambda: day) == (2, 2)
    server_places.write(tmp_path)
    fx = json.loads((tmp_path / "server_places.json").read_text())["captures"]["HYPSO-2"][name][3]
    assert fx["ig"] == 0 and fx["gcp"] == 1 and fx["slc"] == 1 and fx["l1a"] == 1 and fx["bip"] == 1 and fx["rgbc"] == 0
    assert fx["cl"] == 14.4 and fx["stb"] == 0.0 and fx["poe"] == 0 and fx["dc"] == 11 and "flags" not in fx
    assert server_places.fetch(tmp_path, "HYPSO-2", 600, get=get, sleep=lambda s: None, now=lambda: day + 3600) == (0, 0)   # not twice a day
    indirect["now"] = True
    assert server_places.fetch(tmp_path, "HYPSO-2", 600, get=get, sleep=lambda s: None, now=lambda: day + 2 * 86400) == (1, 0)   # the young one only
    server_places.write(tmp_path)
    assert json.loads((tmp_path / "server_places.json").read_text())["captures"]["HYPSO-2"][name][3]["ig"] == 1
    assert server_places.fetch(tmp_path, "HYPSO-2", 600, get=get, sleep=lambda s: None, now=lambda: day + 5 * 86400) == (0, 0)   # has it now
