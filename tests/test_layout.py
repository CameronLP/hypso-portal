"""The package's three parts: web (the server), build (the makers), common; the old module names still work."""
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
HEAVY = ("numpy", "scipy", "matplotlib", "netCDF4", "xarray", "pandas", "PIL", "shapefile")


def test_old_names_are_the_new_modules():
    import portal.build.reports
    import portal.reports
    import portal.serve
    import portal.web.serve
    assert portal.reports is portal.build.reports and portal.serve is portal.web.serve
    from portal.reports import report_dir, MARKER  # noqa: F401  (as refresh.sh's tools and old notes use them)


def test_old_commands_still_run():
    for name in ("reports", "facts", "places", "provenance", "demo", "serve"):
        done = subprocess.run([sys.executable, "-m", f"portal.{name}", "--help"], cwd=HERE, capture_output=True, text=True)
        assert done.returncode == 0 and "usage" in done.stdout, (name, done.stderr[-300:])


def test_the_web_server_needs_no_science_libraries():
    code = "import sys, portal.web.serve; print(' '.join(m for m in " + repr(HEAVY) + " if m in sys.modules))"
    done = subprocess.run([sys.executable, "-c", code], cwd=HERE, capture_output=True, text=True)
    assert done.returncode == 0 and done.stdout.strip() == "", done.stdout + done.stderr[-300:]


def test_web_does_not_import_build():
    for f in (HERE / "portal" / "web").glob("*.py"):
        assert "portal.build" not in f.read_text(), f.name
    for f in (HERE / "portal" / "common").glob("*.py"):
        assert "portal.build" not in f.read_text() and "portal.web" not in f.read_text(), f.name


def test_the_server_starts_nothing():
    """No process and no background work in the server's own code: that is the worker's (portal.worker)."""
    serve = (HERE / "portal/web/serve.py").read_text()
    assert "subprocess" not in serve and "Popen" not in serve
    assert "follow_forever" not in serve and "schedule_forever" not in serve and "watch_places" not in serve
