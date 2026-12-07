"""The permissions for releases and the queue: reprocess, experimental slots, urgent priority; given one by one."""
from portal.web.accounts import NEW_PERMISSIONS, PERMISSIONS, SIGNIN_PERMISSIONS, effective, role_of


def test_release_permissions_given_alone():
    for p in ("reprocess", "experimental", "urgent", "queue"):
        assert p in PERMISSIONS and p in effective(["admin"])               # admin gives everything
        assert p not in NEW_PERMISSIONS and p not in SIGNIN_PERMISSIONS     # never given by default
    assert role_of(["view", "reprocess", "urgent"]) == "user" and role_of(["admin"]) == "admin"
