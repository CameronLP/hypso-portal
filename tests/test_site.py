import re
from collections import Counter
from pathlib import Path

SITE = Path(__file__).resolve().parents[1] / "site"


def test_no_name_is_declared_twice():
    """A second declaration stops the whole script."""
    text = (SITE / "app.js").read_text()
    names = re.findall(r"^(?:async )?function (\w+)|^(?:const|let) (\w+) =", text, re.M)
    assert [n for n, k in Counter(a or b for a, b in names).items() if k > 1] == []


def test_styles_are_closed():
    depth = 0
    for n, line in enumerate((SITE / "style.css").read_text().splitlines(), 1):
        depth += line.count("{") - line.count("}")
        assert depth >= 0, n
        assert depth == 0 or line.startswith(("@media", "@container", "  ")), f"line {n}: not closed"
    assert depth == 0


def test_pages_files_exist():
    html = (SITE / "index.html").read_text()
    for name in re.findall(r'(?:src|href)="((?!#|https?:)[^"]+)"', html):
        assert (SITE / name).is_file(), name


def test_no_inline_event_handlers():
    """The content security policy blocks them (script-src 'self'): set handlers in the script instead."""
    for path in [SITE / "app.js", *sorted((SITE / "js").glob("*.js"))]:
        assert not re.search(r"""<[a-z][^<>]*\son[a-z]+=["']""", path.read_text()), path.name
