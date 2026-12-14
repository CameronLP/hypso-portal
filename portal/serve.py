"""Moved to ``portal.web.serve``; this name still works (``python -m portal.serve``, imports) for refresh.sh and old notes."""
import sys

from portal.web import serve as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
