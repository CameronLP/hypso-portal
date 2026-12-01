import sys

from portal import reports


def command(code):
    return [sys.executable, "-c", code]


def test_report_replaces_only_when_it_worked(tmp_path):
    target = tmp_path / "standard" / "venice_1"
    page = f"open({str(target.with_name('.venice_1.new') / 'page.json')!r}, 'w').write('one')"
    assert reports.make_report(tmp_path, target, "f1", command(page))
    assert (target / "page.json").read_text() == "one" and reports.up_to_date(target, "f1")
    assert not reports.up_to_date(target, "f2")
    assert not reports.make_report(tmp_path, target, "f2", command("raise SystemExit(1)"))
    assert not reports.make_report(tmp_path, target, "f2", command("pass"))
    assert (target / "page.json").read_text() == "one" and reports.up_to_date(target, "f1")
    assert sorted(p.name for p in target.parent.iterdir()) == ["venice_1", "venice_1.log"]


def test_only_library_folders_have_reports(tmp_path):
    assert reports.report_dir(tmp_path, "/d/library/standard/captures/venice_1", "venice_1") == tmp_path / "standard" / "venice_1"
    assert reports.report_dir(tmp_path, "/d/other/venice_1", "venice_1") is None
