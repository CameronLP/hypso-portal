"""Moved to ``portal.build.variants``; this name still works (``import portal.variants``) for refresh.sh and old notes."""
import sys

from portal.build import variants as _moved

sys.modules[__name__] = _moved
