"""Lives in ``portal.build.positions``; this name is what the web part's jobs run (``python -m portal.positions``)."""
import sys

from portal.build import positions as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
