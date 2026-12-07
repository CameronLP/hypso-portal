import calendar
import threading
import time

import pytest

from portal.web.accounts import AccountError, Accounts
from portal.web.serve import make_server
from portal.web.usage import GB, OverAllocation, Usage
from test_serve import get, server  # noqa: F401  (the server fixture: one capture with a 100-byte data file)


class Clock:
    now = calendar.timegm((2026, 12, 2, 12, 0, 0))

    def __call__(self):
        return self.now


@pytest.fixture
def usage(tmp_path):
    accounts = Accounts(tmp_path / "a.sqlite", Clock())
    for name, role in (("boss", "admin"), ("ann", "view download order request datasets feature")):
        accounts.invite(name, role)
    return Usage(accounts)


def test_unlimited_at_first(usage):
    ann = usage.accounts.person("ann")
    usage.check_download(ann, 10 * GB)
    usage.check_process(ann, 10_000)
    usage.check_download(None, GB)                          # visitors have no quota
    usage.charge_download("ann", "d/c_1/a.nc", "c_1", 500)
    usage.charge_download("ann", "d/c_1/b.nc", "c_1", 300)
    usage.charge_process("ann", 6, 2, "request 1", "boss")
    assert usage.used("ann", 0) == {"units": 6, "bytes": 800, "files": 2, "captures": 1, "runs": 1} and not usage.limited()


def test_two_quotas_and_the_wait(usage):
    ann, boss = usage.accounts.person("ann"), usage.accounts.person("boss")
    usage.set_settings({"quota_process_units": 10, "process_period_days": 2, "process_cooldown_min": 60, "quota_download_gb": 1, "download_period_days": 30})
    assert usage.limited()
    usage.check_process(ann, 3)
    usage.charge_process("ann", 3, 1, "request 1", "boss")
    with pytest.raises(OverAllocation, match="wait until"):
        usage.check_process(ann, 3)
    usage.clock.now += 3600
    with pytest.raises(OverAllocation, match="processing quota"):     # 3 used + 9 > 10
        usage.check_process(ann, 9)
    usage.check_process(ann, 7)
    usage.charge_download("ann", "d/c/a.nc", "c", GB // 2)
    with pytest.raises(AccountError, match="download quota"):
        usage.check_download(ann, GB)
    usage.check_download(boss, 5 * GB)                               # admins are not limited
    usage.set_limits("ann", {"quota_process_units": 100, "quota_download_gb": None})
    usage.check_process(ann, 20)
    assert usage.allowance(ann)["quota"] == {"process_units": 100, "download_gb": 1}
    usage.clock.now += 3 * 86400                                     # out of the processing period, not of the download period
    a = usage.allowance(ann)
    assert a["process"]["units"] == 0 and a["download"]["bytes"] == GB // 2
    for bad in ({"quota_process_units": -1}, {"process_period_days": 0}, {"download_period_days": 0}, {"quota_download_gb": 1.5}, {"price_download_gb": 1}, {}):
        with pytest.raises(AccountError):
            usage.set_settings(bad)
    with pytest.raises(AccountError):
        usage.set_limits("nobody", {})


def test_refunds(usage):
    usage.charge_process("ann", 12, 4, "request 7", "boss")
    usage.refund_process("ann", 1, "request 7", "1 of 4 captures not processed")
    usage.refund_process("ann", 9, "request 7", "again")                     # never more than was counted and not given back yet
    usage.refund_process("ann", 1, "request 8", "")                          # nothing counted
    assert usage.used("ann", 0)["units"] == 0
    usage.charge_process("ann", 12, 4, "request 7", "boss")                 # tried again
    usage.refund_process("ann", 3, "request 7", "3 of 4 captures not processed")
    assert usage.used("ann", 0)["units"] == 3 and [r["kind"] for r in usage.lines("ann")] == ["refund", "process", "refund", "refund", "process"]
    usage.accounts.remove("ann")                                       # the ledger stays
    assert [p["account"] for p in usage.people() if p["name"] == "ann"] == [False] and usage.used("ann", 0)["units"] == 3


def settled(read, want):
    """The charge is written once the response is out: wait a moment for it."""
    for _ in range(50):
        if read() == want:
            return True
        time.sleep(0.02)
    return read() == want


def test_downloads_are_metered_and_limited(server, tmp_path):  # noqa: F811
    people = Accounts(tmp_path / "accounts.sqlite")
    ann = "session=" + people.join(people.invite("ann", "view download order request datasets feature"), "a long password")
    data = "/files/d/venice_1/a.L1C.nc"
    assert get(server, data, Cookie=ann)[0] == 200 and get(server, data, Cookie=ann, Range="bytes=90-")[0] == 206
    assert get(server, "/files/d/venice_1/images/thumb.webp", Cookie=ann)[0] == 200          # pictures are not metered
    assert get(server, data)[0] == 200                                                        # a visitor
    u = Usage(people)
    assert settled(lambda: u.used("ann", 0), {"units": 0, "bytes": 110, "files": 1, "captures": 1, "runs": 0}) and settled(lambda: u.used("(visitor)", 0)["bytes"], 100)
    u.set_settings({"quota_download_gb": 1})                         # 1 GB: 210 bytes used
    u.record("ann", "download", bytes=GB - 150, ref="d/venice_1/big.nc", detail="venice_1")
    status, body, _ = get(server, data, Cookie=ann)
    assert status == 402 and b"download quota" in body and get(server, data)[0] == 200               # visitors have no quota
    assert get(server, data + "?check", Cookie=ann)[0] == 402 and b'"metered": true' in get(server, "/api/me")[1]
    status, body, _ = get(server, data + "?check")
    assert status == 200 and b'"size": 100' in body
    assert get(server, data, Cookie=ann, Range="bytes=90-")[0] == 206 and settled(lambda: u.used("ann", 0)["bytes"], GB - 150 + 110 + 10)   # 10 bytes fit
    key = people.download_key(people.person("ann"), ["venice_1"])
    s = make_server(tmp_path / "catalog", port=0, reports=tmp_path / "reports", accounts=tmp_path / "accounts.sqlite", require_login=True, visitors="view")
    threading.Thread(target=s.serve_forever, daemon=True).start()
    assert get(s.server_address[1], data, **{"X-Download-Key": key})[0] == 402                    # a script: counted for its owner
    u.set_limits("ann", {"quota_process_units": None, "quota_download_gb": 2})
    assert get(s.server_address[1], data, **{"X-Download-Key": key})[0] == 200 and settled(lambda: u.used("ann", 0)["bytes"], GB - 150 + 220)
    s.shutdown()
