"""The permissions for releases and the queue: reprocess, experimental slots, processing at once (and Urgent); given one by one."""
from portal.web.accounts import NEW_PERMISSIONS, PERMISSIONS, SIGNIN_PERMISSIONS, effective, role_of


def test_release_permissions_given_alone():
    for p in ("reprocess", "experimental", "process_now", "queue"):
        assert p in PERMISSIONS and p in effective(["admin"])               # admin gives everything
        assert p not in NEW_PERMISSIONS and p not in SIGNIN_PERMISSIONS     # never given by default
    assert role_of(["view", "reprocess", "process_now"]) == "user" and role_of(["admin"]) == "admin"


def test_split_of_2026_12_07_keeps_what_each_could_do():
    from portal.web.accounts import permission_list, renamed, split_permissions
    assert split_permissions(["view", "request"]) == ["view", "request", "choose_setup"]
    assert split_permissions(["view", "process", "queue"]) == ["view", "process", "process_now", "choose_setup", "queue"]
    assert split_permissions(["view", "urgent"]) == ["view", "process_now"]
    assert split_permissions(["view", "download"]) == ["view", "download"]
    assert "urgent" not in PERMISSIONS and renamed(["urgent", "view"]) == ["process_now", "view"]
    assert permission_list("view urgent") == ["view", "process_now"]             # an invitation or request from before


def test_split_once_on_an_old_database(tmp_path):
    import sqlite3
    from portal.web.accounts import Accounts
    a = Accounts(tmp_path / "a.sqlite")
    a.invite("old", "view request process")
    with sqlite3.connect(tmp_path / "a.sqlite") as db:                          # as before the split
        db.execute("UPDATE users SET permissions = 'view request process urgent' WHERE name = 'old'")
        db.execute("DELETE FROM options WHERE name = 'perm_split'")
    assert Accounts(tmp_path / "a.sqlite").permissions("old") == {"view", "request", "process", "process_now", "choose_setup"}
    a.invite("new", "view request")
    assert Accounts(tmp_path / "a.sqlite").permissions("new") == {"view", "request"}     # once only: later accounts as given
