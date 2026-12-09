"""``python -m portal.mail test ADDRESS`` or ``settings``: the mail settings (``portal.common.mail``)."""
import sys

from portal.common import mail as _moved

if __name__ == "__main__":
    raise SystemExit(_moved.main())
sys.modules[__name__] = _moved
