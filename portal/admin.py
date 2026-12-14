"""Moved to ``portal.web.admin``; this name still works (``import portal.admin``) for refresh.sh and old notes."""
import sys

from portal.web import admin as _moved

sys.modules[__name__] = _moved
