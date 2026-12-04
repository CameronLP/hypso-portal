"""Where captures and reports are: <root>/YYYY/YYYY_MM/<capture>, the same as hypso_workflow.layout."""
import pytest

from portal.common.paths import capture_folder, library_of, report_dir, shard

A = "aeronetvenice_2025-03-04T10-38-05Z"


def test_shard():
    assert shard(A) == ("2025", "2025_03") and shard("odd") == ("undated",)


def test_same_as_the_workflow():
    layout = pytest.importorskip("hypso_workflow.layout")
    for name in (A, "some_target_2024-12-31T23-59-59Z", "odd", "x_2025-1-1"):
        assert shard(name) == layout.shard(name)


def test_report_dir(tmp_path):
    lib = tmp_path / "HYPSO" / "library" / "captures"
    assert library_of(lib / "2025" / "2025_03" / A) == "library" == library_of(lib / A)
    assert library_of(tmp_path / "elsewhere" / A) is None and report_dir(tmp_path / "r", tmp_path / "elsewhere" / A, A) is None
    assert report_dir(tmp_path / "r", lib / "2025" / "2025_03" / A, A) == tmp_path / "r" / "library" / "2025" / "2025_03" / A


def test_a_flat_folder_is_used_until_it_is_moved(tmp_path):
    (tmp_path / A).mkdir()
    assert capture_folder(tmp_path, A) == tmp_path / A
    (tmp_path / "2025" / "2025_03" / A).mkdir(parents=True)
    assert capture_folder(tmp_path, A) == tmp_path / "2025" / "2025_03" / A
    assert capture_folder(tmp_path, "new_2026-01-01T00-00-00Z") == tmp_path / "2026" / "2026_01" / "new_2026-01-01T00-00-00Z"


def test_capture_files_reads_both_layouts(tmp_path):
    from portal.common.paths import capture_files
    for rel in ("lib/2025/2025_03/a_2025-03-04T10-38-05Z", "lib/b_2026-11-09T11-13-59Z", "lib/undated/odd", "lib/2025/notes"):
        (tmp_path / rel).mkdir(parents=True)
        (tmp_path / rel / "report.json").write_text("{}")
    found = sorted(p.parent.name for p in capture_files(tmp_path, "*", "report.json"))
    assert found == ["a_2025-03-04T10-38-05Z", "b_2026-11-09T11-13-59Z", "odd"]
