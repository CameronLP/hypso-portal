"""Moved to ``portal.build.webp``; this name still works (``python -m portal.webp``, imports) for refresh.sh and old notes."""
import sys

from portal.build import webp as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
