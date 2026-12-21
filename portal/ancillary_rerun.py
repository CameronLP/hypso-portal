"""Lives in ``portal.build.ancillary_rerun``; this name is what the web part's jobs run (``python -m portal.ancillary_rerun``)."""
import sys

from portal.build import ancillary_rerun as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
