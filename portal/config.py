"""Moved to ``portal.common.config``; this name still works (``import portal.config``) for refresh.sh and old notes."""
import sys

from portal.common import config as _moved

sys.modules[__name__] = _moved
