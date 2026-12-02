import calendar
import threading
import time

import pytest

from portal.accounts import AccountError, Accounts
from portal.serve import make_server
from portal.usage import GB, Usage
from test_serve import get, server  # noqa: F401  (the server fixture: one capture with a 100-byte data file)


class Clock:
    now = calendar.timegm((2026, 12, 2, 12, 0, 0))

    def __call__(self):
        return self.now


@pytest.fixture
def usage(tmp_path):
    accounts = Accounts(tmp_path / "a.sqlite", Clock())
    for name, role in (("boss", "admin"), ("ann", "member")):
        accounts.invite(name, role)
    return Usage(accounts)


def test_free_and_unlimited_at_first(usage):
    ann = usage.accounts.person("ann")
    usage.check_download(ann, 10 * GB)
    usage.check_process(ann, 10_000)
    usage.check_download(None, GB)                          # visitors, as long as downloads are free
    usage.charge_download("ann", "d/c_1/a.nc", "c_1", 500)
    usage.charge_download("ann", "d/c_1/b.nc", "c_1", 300)
    usage.charge_process("ann", 6, 2, "request 1", "boss")
    assert usage.used("ann", 0) == {"units": 6, "bytes": 800, "files": 2, "captures": 1, "runs": 1} and usage.balance("ann") == 0


def test_quota_cooldown_and_credits(usage):
    ann, boss = usage.accounts.person("ann"), usage.accounts.person("boss")
    usage.set_settings({"quota_process_units": 10, "quota_download_gb": 1, "process_cooldown_min": 60, "price_process_unit": 2, "price_download_gb": 100})
    with pytest.raises(AccountError, match="not enough credits"):
        usage.check_process(ann, 3)
    with pytest.raises(AccountError, match="sign in"):
        usage.check_download(None, 1)
    usage.grant("boss", "ann", 50, "project X")
    usage.check_process(ann, 3)
    usage.charge_process("ann", 3, 1, "request 1", "boss")
    assert usage.balance("ann") == 44
    with pytest.raises(AccountError, match="wait until"):          # the cooldown
        usage.check_process(ann, 3)
    usage.clock.now += 3600
    with pytest.raises(AccountError, match="processing quota"):     # 3 used + 9 > 10
        usage.check_process(ann, 9)
    usage.check_process(ann, 7)
    with pytest.raises(AccountError, match="download quota"):
        usage.check_download(ann, 2 * GB)
    with pytest.raises(AccountError, match="not enough credits"):   # 0.5 GB costs 50
        usage.check_download(ann, GB // 2)
    usage.check_download(boss, 5 * GB)                               # admins are not limited
    usage.set_limits("ann", {"quota_process_units": 100, "quota_download_gb": None})
    usage.check_process(ann, 20)                                      # over the default quota, 40 of the 44 credits
    assert usage.allowance(ann)["quota"] == {"process_units": 100, "download_gb": 1}
    usage.clock.now += 8 * 86400                                     # out of the period
    assert usage.allowance(ann)["used"]["units"] == 0
    for bad in ({"quota_process_units": -1}, {"usage_period_days": 0}, {"price_download_gb": 1.5}, {}):
        with pytest.raises(AccountError):
            usage.set_settings(bad)
    with pytest.raises(AccountError):
        usage.grant("boss", "nobody", 5, "")


def test_refund_and_statement(usage):
    usage.set_settings({"price_process_unit": 2})
    usage.grant("boss", "ann", 100, "start")
    usage.charge_process("ann", 12, 4, "request 7", "boss")
    usage.set_settings({"price_process_unit": 5})                   # a new price does not change what was charged
    usage.refund_process("ann", 1, "request 7", "1 of 4 captures not processed")
    usage.refund_process("ann", 9, "request 7", "again")                     # never more than was charged and not given back yet
    usage.refund_process("ann", 1, "request 8", "")                          # nothing charged
    assert usage.balance("ann") == 100 - 24 + 24
    usage.charge_process("ann", 12, 4, "request 7", "boss")                 # tried again (at the price of then)
    usage.refund_process("ann", 3, "request 7", "3 of 4 captures not processed")
    assert usage.balance("ann") == 100 - 60 + 45 and usage.used("ann", 0)["units"] == 3
    usage.clock.now = calendar.timegm((2027, 1, 5, 0, 0, 0))
    usage.grant("boss", "ann", -10, "correction")
    december = usage.statement("ann", "2026-12")
    assert december["reference"] == "STMT-202612-ann" and december["opening"] == 0 and december["closing"] == 85
    assert [r["kind"] for r in december["lines"]] == ["grant", "process", "refund", "refund", "process", "refund"] and december["totals"]["process"] == -84
    january = usage.statement("ann", "2027-01")
    assert january["opening"] == 85 and january["closing"] == 75 and [r["kind"] for r in january["lines"]] == ["adjust"]
    assert usage.statement("ann", "2026-12") == december | {"made": usage.clock.now}     # the same, made again later
    assert usage.months("ann") == ["2027-01", "2026-12"]
    for bad in ("2026-13", "26-12", None):
        with pytest.raises(AccountError):
            usage.statement("ann", bad)
    usage.accounts.remove("ann")                                       # the ledger stays
    assert usage.balance("ann") == 75 and [p["account"] for p in usage.people() if p["name"] == "ann"] == [False]


def settled(read, want):
    """The charge is written once the response is out: wait a moment for it."""
    for _ in range(50):
        if read() == want:
            return True
        time.sleep(0.02)
    return read() == want


def test_downloads_are_metered_and_limited(server, tmp_path):  # noqa: F811
    people = Accounts(tmp_path / "accounts.sqlite")
    ann = "session=" + people.join(people.invite("ann", "member"), "a long password")
    data = "/files/d/venice_1/a.L1C.nc"
    assert get(server, data, Cookie=ann)[0] == 200 and get(server, data, Cookie=ann, Range="bytes=90-")[0] == 206
    assert get(server, "/files/d/venice_1/images/thumb.webp", Cookie=ann)[0] == 200          # pictures are not metered
    assert get(server, data)[0] == 200                                                        # a visitor
    u = Usage(people)
    assert settled(lambda: u.used("ann", 0), {"units": 0, "bytes": 110, "files": 1, "captures": 1, "runs": 0}) and settled(lambda: u.used("(visitor)", 0)["bytes"], 100)
    u.set_settings({"price_download_gb": 1_000_000})                 # 100 bytes cost 0.1 credits
    status, body, _ = get(server, data, Cookie=ann)
    assert status == 402 and b"not enough credits" in body and get(server, data)[0] == 402
    assert get(server, data + "?check", Cookie=ann)[0] == 402 and b'"metered": true' in get(server, "/api/me")[1]
    u.grant("boss", "ann", 1, "")
    status, body, _ = get(server, data + "?check", Cookie=ann)
    assert status == 200 and b'"size": 100' in body and u.balance("ann") == 1            # asking costs nothing
    assert get(server, data, Cookie=ann)[0] == 200 and settled(lambda: round(u.balance("ann"), 6), 0.9)
    key = people.download_key(people.person("ann"), ["venice_1"])
    s = make_server(tmp_path / "catalog", port=0, reports=tmp_path / "reports", accounts=tmp_path / "accounts.sqlite", require_login=True, visitors="view")
    threading.Thread(target=s.serve_forever, daemon=True).start()
    assert get(s.server_address[1], data, **{"X-Download-Key": key})[0] == 200 and settled(lambda: round(u.balance("ann"), 6), 0.8)     # a script: charged to its owner
    s.shutdown()
