"""Lives in ``portal.build.library_checksums``; this name is what the web part's jobs run (``python -m portal.library_checksums``)."""
import sys

from portal.build import library_checksums as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
