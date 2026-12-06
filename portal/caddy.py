"""``python -m portal.caddy run``: Caddy in front of the server (``portal.web.caddy``)."""
import sys

from portal.web import caddy as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
