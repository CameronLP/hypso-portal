"""Moved to ``portal.web.accounts``; this name still works (``python -m portal.accounts``, imports) for refresh.sh and old notes."""
import sys

from portal.web import accounts as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
