"""The one Processing queue page: managers see everything (who asked, who queued, captures, job files to download),
who may submit processing sees the order of the jobs with only their own in full; finished requests can be hidden."""
import http.client
import json
import threading

import pytest

from portal.web.accounts import Accounts
from portal.web.serve import make_server

ASK = {"captures": ["venice_2025-03-04T10-38-05Z HYPSO-2"], "methods": ["dps"], "reason": "x"}


@pytest.fixture
def site(tmp_path):
    catalog, reports, tree = tmp_path / "catalog", tmp_path / "reports", tmp_path / "tree"
    for folder in (catalog, reports, tree / "datasets/korea", tmp_path / "queue/done", tmp_path / "queue/cleared"):
        folder.mkdir(parents=True)
    (catalog / "captures.json").write_text("{}")
    (tree / "datasets/korea/workflow.yaml").write_text("dataset: korea\npassword: hunter2\nmethods: [dps]\n")
    people = Accounts(tmp_path / "a.sqlite")
    cookies = {n: people.join(people.invite(n, r), "a long password") for n, r in
               (("boss", "admin"), ("ann", "view download order request"), ("pat", "view download order request"), ("vic", "view"))}
    request = people.add_request(people.user(cookies["ann"]), "processing", ASK)
    people.set_request(request, "queued")
    folder = tmp_path / "requests" / str(request)
    folder.mkdir(parents=True)
    (folder / "workflow.yaml").write_text("dataset: request-1\n")
    (folder / "captures.txt").write_text("venice_2025-03-04T10-38-05Z HYPSO-2\n")
    (folder / "started_by").write_text("boss\n2026-12-07 10:00\n")
    (tmp_path / "queue" / f"20261207T100000_1_request-{request}.job").write_text(f"request-{request}\n0\n\n")
    (tmp_path / "queue/20261207T100001_2_korea.job").write_text("korea\n0\n\n")
    (tmp_path / "queue/done/20261206T100000_3_korea.job").write_text("korea\n0\n\n")
    s = make_server(catalog, port=0, reports=reports, accounts=tmp_path / "a.sqlite", tree=tree)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    yield s.server_address[1], cookies, people, request
    s.shutdown()


def get(port, path, cookie=None):
    c = http.client.HTTPConnection("127.0.0.1", port)
    c.request("GET", path, headers={"Cookie": f"session={cookie}"} if cookie else {})
    r = c.getresponse()
    return r.status, r.read()


def test_who_sees_what_of_the_queue(site):
    port, cookies, _, request = site
    status, body = get(port, "/api/queue", cookies["boss"])
    q = json.loads(body)
    assert status == 200 and q["manage"]
    mine = next(j for j in q["jobs"] if j.get("request") == request)
    assert (mine["asked_by"], mine["queued_by"], mine["queued"], mine["captures_list"]) == ("ann", "boss", "2026-12-07 10:00", ASK["captures"])
    assert next(j for j in q["jobs"] if j["dataset"] == "korea")["queued_by"].startswith("command line")
    assert len(q["done"]) == 1
    ann = json.loads(get(port, "/api/queue", cookies["ann"])[1])
    assert not ann["manage"] and ann["done"] == [] and ann["log"] == [] and ann["runs"] == []
    assert [j["mine"] for j in ann["jobs"]] == [True, False] and ann["jobs"][0]["captures_list"] == ASK["captures"]
    pat = json.loads(get(port, "/api/queue", cookies["pat"])[1])
    other = pat["jobs"][0]
    assert other["dataset"] == "a request of another person" and other["asked_by"] == "" and other["captures_list"] == [] and "ann" not in json.dumps(pat)
    assert get(port, "/api/queue", cookies["vic"])[0] == 403 and get(port, "/api/queue")[0] in (401, 403)


def test_job_files_to_download(site):
    port, cookies, _, request = site
    status, body = get(port, f"/api/queue/file/waiting/20261207T100000_1_request-{request}.job", cookies["boss"])
    assert status == 200 and b"## workflow.yaml" in body and b"## captures.txt" in body and b"venice_2025" in body
    status, body = get(port, "/api/queue/file/done/20261206T100000_3_korea.job", cookies["boss"])
    assert status == 200 and b"methods: [dps]" in body and b"hunter2" not in body
    assert get(port, "/api/queue/file/done/20261206T100000_3_korea.job", cookies["ann"])[0] == 403
    for bad in ("/api/queue/file/done/..%2Fx.job", "/api/queue/file/elsewhere/a.job", "/api/queue/file/done/missing.job"):
        assert get(port, bad, cookies["boss"])[0] in (400, 403, 404)


def test_hide_finished_requests(site):
    _, cookies, people, request = site
    ann, pat, boss = (people.user(cookies[n]) for n in ("ann", "pat", "boss"))
    assert people.hide_requests(ann, [request]) == 0                   # queued: not finished, stays
    people.set_request(request, "done")
    assert people.hide_requests(pat, [request]) == 0                   # not hers
    assert people.hide_requests(ann, [request]) == 1
    row = next(r for r in people.requests() if r["id"] == request)
    assert (row["hidden_own"], row["hidden_staff"]) == (1, 0)
    assert people.hide_requests(pat, [request], staff=True) == 0 and people.hide_requests(boss, [request], staff=True) == 1
    assert people.hide_requests(ann, [request], hide=False) == 1
    assert next(r for r in people.requests() if r["id"] == request)["hidden_own"] == 0
    for bad in ("1", [True], ["1"], list(range(5001))):
        with pytest.raises(Exception):
            people.hide_requests(ann, bad)


def test_run_log_for_its_person_and_who_runs_the_queue(site):
    from pathlib import Path
    port, cookies, people, request = site
    folder = Path(people.path).parent / "requests" / str(request)
    (folder / "run.log").write_text(f"12:00 started\n12:01 password=hunter2\n12:02 wrote {Path.home()}/HYPSO/x.nc\n")
    status, body = get(port, f"/api/requests/{request}/log", cookies["ann"])
    log = json.loads(body)["log"]
    assert status == 200 and "12:00 started" in log and "hunter2" not in log and "~/HYPSO/x.nc" in log and str(Path.home()) not in log
    assert get(port, f"/api/requests/{request}/log", cookies["boss"])[0] == 200
    assert get(port, f"/api/requests/{request}/log", cookies["pat"])[0] == 404 and get(port, f"/api/requests/{request}/log")[0] == 401
    assert get(port, "/api/requests/999/log", cookies["boss"])[0] == 404
    first = json.loads(body)
    assert first["start"] == 0 and first["size"] == len((folder / "run.log").read_bytes())
    with open(folder / "run.log", "a") as f:                            # following a run: only the new whole lines
        f.write("12:03 l2a.dps done\n12:04 half a li")
    status, body = get(port, f"/api/requests/{request}/log?from={first['size']}", cookies["ann"])
    more = json.loads(body)
    assert status == 200 and more["log"] == "12:03 l2a.dps done\n" and more["start"] == first["size"]
    assert more["size"] == first["size"] + len("12:03 l2a.dps done\n")
    assert json.loads(get(port, f"/api/requests/{request}/log?from=999999", cookies["ann"])[1])["start"] == 0   # written again: from 0
    assert get(port, f"/api/requests/{request}/log?from=x", cookies["ann"])[0] == 400
    status, body = get(port, f"/api/requests/{request}/log?full=1", cookies["ann"])
    assert status == 200 and b"12:04 half a li" in body and b"hunter2" not in body
    assert "steps" in first and "failures" in first and "progress" in first


def test_old_jobs_by_age_and_totals(site, tmp_path):
    import os
    import time
    port, cookies, _, _ = site
    done = tmp_path / "queue/done"
    for i, days in enumerate((1, 40, 400)):
        f = done / f"2025010{i + 1}T100000_{i + 5}_old{i}.job"
        f.write_text("korea\n0\n\n")
        then = time.time() - days * 86400
        os.utime(f, (then, then))
    (done / "20251399T999999_x.job").write_text("odd\n0\n\n")              # an impossible time in the name: still listed
    q = json.loads(get(port, "/api/queue", cookies["boss"])[1])
    assert any(j["file"] == "20251399T999999_x.job" for j in q["done"])
    (done / "20251399T999999_x.job").unlink()
    assert q["done_total"] == 5 and q["cleared_total"] == 0
    from portal.web.runs import Runs
    runs = Runs(tmp_path / "tree", tmp_path, None)
    assert runs.queue_forget("done", older_days=30) == 2
    assert sorted(p.name for p in (tmp_path / "queue/forgotten/done").glob("*.job")) == ["20250102T100000_6_old1.job", "20250103T100000_7_old2.job"]
    for bad in (0, -1, 4000, "30", True, 2.5):
        with pytest.raises(Exception):
            runs.queue_forget("done", older_days=bad)


def test_capture_page_names_its_requests(site):
    port, cookies, _, request = site
    path = "/api/requests/of/venice_2025-03-04T10-38-05Z"
    ann = json.loads(get(port, path, cookies["ann"])[1])["requests"]
    assert [(r["id"], r["own"], "user" in r) for r in ann] == [(request, True, False)]
    assert json.loads(get(port, path, cookies["pat"])[1])["requests"] == []
    boss = json.loads(get(port, path, cookies["boss"])[1])["requests"]
    assert boss[0]["user"] == "ann" and boss[0]["methods"] == ["dps"] and not boss[0]["own"]
    assert json.loads(get(port, "/api/requests/of/elsewhere_2025-01-01T00-00-00Z", cookies["ann"])[1])["requests"] == []
    assert get(port, path)[0] == 401 and get(port, "/api/requests/of/a%20b", cookies["ann"])[0] == 400


def test_open_requests_mark_their_captures(site):
    port, cookies, _, request = site
    name = "venice_2025-03-04T10-38-05Z"
    ann = json.loads(get(port, "/api/requests/open", cookies["ann"])[1])["captures"]
    assert ann == {name: {"status": "queued", "state": "waiting", "own": True, "id": request}}
    pat = json.loads(get(port, "/api/requests/open", cookies["pat"])[1])["captures"]
    assert pat == {name: {"status": "queued", "state": "waiting", "own": False}}        # another's request: not which one
    assert json.loads(get(port, "/api/requests/open", cookies["boss"])[1])["captures"][name]["id"] == request
    assert get(port, "/api/requests/open")[0] == 401


def test_capture_server_addresses_only_with_the_permission(site):
    port, cookies, _, _ = site
    me = lambda who: json.loads(get(port, "/api/me", cookies[who])[1])["user"]  # noqa: E731
    assert set(me("boss")["servers"]) == {"HYPSO-1", "HYPSO-2"}
    assert "servers" not in me("ann")


def test_status_finds_the_captures_being_processed(tmp_path):
    """Administration, Status: the locked captures, in the flat library and in the year/month layout."""
    from portal.web.admin import system
    (tmp_path / "catalog").mkdir()
    (tmp_path / "catalog" / "captures.json").write_text('{"captures": []}')
    for folder in ("library/captures/a_2026-01-01T00-00-00Z", "library/captures/2026/2026_02/b_2026-02-01T00-00-00Z", "library/captures/c_2026-03-01T00-00-00Z"):
        (tmp_path / folder).mkdir(parents=True)
    for name in ("library/captures/a_2026-01-01T00-00-00Z", "library/captures/2026/2026_02/b_2026-02-01T00-00-00Z"):
        (tmp_path / name / ".lock").write_text("")
    assert system(tmp_path, tmp_path / "catalog", tmp_path / "reports")["locked"] == ["a_2026-01-01T00-00-00Z", "b_2026-02-01T00-00-00Z"]
