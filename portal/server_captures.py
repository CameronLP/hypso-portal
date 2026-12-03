"""Moved to ``portal.build.server_captures``; this name still works (``python -m portal.server_captures``, imports) for refresh.sh and old notes."""
import sys

from portal.build import server_captures as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
