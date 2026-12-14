"""Moved to ``portal.web.logs``; this name still works (``import portal.logs``) for refresh.sh and old notes."""
import sys

from portal.web import logs as _moved

sys.modules[__name__] = _moved
