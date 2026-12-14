"""Moved to ``portal.web.ratings``; this name still works (``import portal.ratings``) for refresh.sh and old notes."""
import sys

from portal.web import ratings as _moved

sys.modules[__name__] = _moved
