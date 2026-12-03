"""Moved to ``portal.build.demo``; this name still works (``python -m portal.demo``, imports) for refresh.sh and old notes."""
import sys

from portal.build import demo as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
