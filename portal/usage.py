"""Moved to ``portal.web.usage``; this name still works (``import portal.usage``) for refresh.sh and old notes."""
import sys

from portal.web import usage as _moved

sys.modules[__name__] = _moved
