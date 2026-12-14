"""Moved to ``portal.build.reports``; this name still works (``python -m portal.reports``, imports) for refresh.sh and old notes."""
import sys

from portal.build import reports as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
