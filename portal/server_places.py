"""Moved to ``portal.build.server_places``; this name still works (``python -m portal.server_places``, imports) for refresh.sh and old notes."""
import sys

from portal.build import server_places as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
