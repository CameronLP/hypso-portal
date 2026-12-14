"""Moved to ``portal.common.security``; this name still works (``import portal.security``) for refresh.sh and old notes."""
import sys

from portal.common import security as _moved

sys.modules[__name__] = _moved
