"""Lives in ``portal.build.validation``; this name is what the web part's jobs run (``python -m portal.validation``)."""
import sys

from portal.build import validation as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
