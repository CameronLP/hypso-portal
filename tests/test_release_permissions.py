"""The permissions for releases and the queue: reprocess, experimental slots, urgent priority; extras, given one by one."""
from portal.web.accounts import EXTRAS, PERMISSIONS, PRESETS, effective, preset_of


def test_extras_not_in_presets():
    for p in ("reprocess", "experimental", "urgent", "queue"):
        assert p in PERMISSIONS and p in EXTRAS
        assert all(p not in preset for preset in PRESETS.values())
        assert p in effective(["admin"])
    assert preset_of(set(PRESETS["member"]) | {"reprocess", "urgent"}) == "member"   # an extra keeps the preset
