"""Lives in ``portal.build.library_usage``; this name is what the web part's jobs run (``python -m portal.library_usage``)."""
import sys

from portal.build import library_usage as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
