"""Moved to ``portal.build.facts``; this name still works (``python -m portal.facts``, imports) for refresh.sh and old notes."""
import sys

from portal.build import facts as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
