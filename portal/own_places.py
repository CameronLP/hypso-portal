"""Moved to ``portal.web.own_places``; this name still works (``import portal.own_places``) for refresh.sh and old notes."""
import sys

from portal.web import own_places as _moved

sys.modules[__name__] = _moved
