"""portal.build.tle: CelesTrak's three-line sets to reports/tle.json; kept when young or when CelesTrak cannot be reached."""
import json
import os

from portal.build import tle

SET = """HYPSO-2                 
1 60531U 24149BR  26339.73975010  .00002582  00000+0  21528-3 0  9997
2 60531  97.6668  53.4349 0001693 158.0425 202.0871 14.99469787125755
"""


def test_parse_and_epoch():
    [s] = tle.parse(SET)
    assert (s["name"], s["norad"], s["epoch"]) == ("HYPSO-2", 60531, "2026-12-05T17:45:14Z")


def test_broken_checksum_left_out():
    assert tle.parse(SET.replace("0  9997", "0  9998")) == []


def test_written_then_kept_while_young(tmp_path):
    asked = []
    get = lambda u: asked.append(u) or (SET if "gp.php" in u else "[]")  # noqa: E731
    tle.main(["--reports", str(tmp_path)], get=get)
    assert json.loads((tmp_path / "tle.json").read_text())["satellites"][0]["norad"] == 60531
    assert json.loads((tmp_path / "tle.json").read_text())["status"] == []
    tle.main(["--reports", str(tmp_path)], get=get)
    assert len(asked) == 2
    old = (tmp_path / "tle.json").stat().st_mtime - 3 * 3600
    os.utime(tmp_path / "tle.json", (old, old))
    tle.main(["--reports", str(tmp_path)], get=get)
    assert len(asked) == 4


def test_kept_when_unreachable(tmp_path):
    (tmp_path / "tle.json").write_text("old")
    def down(u):
        raise OSError("no network")
    tle.main(["--reports", str(tmp_path), "--force"], get=down)
    assert (tmp_path / "tle.json").read_text() == "old"
