"""Moved to ``portal.build.provenance``; this name still works (``python -m portal.provenance``, imports) for refresh.sh and old notes."""
import sys

from portal.build import provenance as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
