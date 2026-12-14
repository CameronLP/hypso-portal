"""Moved to ``portal.common.previews``; this name still works (``import portal.previews``) for refresh.sh and old notes."""
import sys

from portal.common import previews as _moved

sys.modules[__name__] = _moved
