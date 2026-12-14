"""Moved to ``portal.build.renders``; this name still works (``python -m portal.renders``, imports) for refresh.sh and old notes."""
import sys

from portal.build import renders as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
