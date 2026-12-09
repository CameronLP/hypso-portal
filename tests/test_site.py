import re
from collections import Counter
from pathlib import Path

SITE = Path(__file__).resolve().parents[1] / "site"


def script() -> str:
    """The site's script: app.js and its modules (js/)."""
    return "\n".join(p.read_text() for p in [SITE / "app.js", *sorted((SITE / "js").glob("*.js"))])


def test_no_name_is_declared_twice():
    """A name declared in two of the script's modules is two different things: confusing, and an import picks one."""
    names = re.findall(r"^(?:export )?(?:async )?function (\w+)|^(?:export )?(?:const|let) (\w+) =", script(), re.M)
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


def test_module_imports_are_exported():
    """Each name a module imports is exported by the module it names (a wrong one stops the whole site)."""
    files = [SITE / "app.js", *sorted((SITE / "js").glob("*.js"))]
    exported = {}
    for p in files:
        text = p.read_text()
        names = set(re.findall(r"^export (?:async )?(?:function|class) ([\w$]+)", text, re.M))
        for decl in re.findall(r"^export (?:const|let) (.+)", text, re.M):         # export const a = 1, b = 2: the names before each top-level "="
            depth, start, out = 0, 0, []
            for i, ch in enumerate(decl):
                depth += ch in "([{" ; depth -= ch in ")]}"
                if ch == "," and depth == 0:
                    out.append(decl[start:i]); start = i + 1
            out.append(decl[start:])
            names |= {m.group(1) for part in out if (m := re.match(r"\s*([\w$]+)\s*=", part))}
        exported[p.resolve()] = names
    for p in files:
        for names, source in re.findall(r'^import \{ ([^}]+) \} from "([^"]+)";', p.read_text(), re.M):
            target = (p.parent / source).resolve()
            assert target in exported, f"{p.name}: {source} is not there"
            missing = {n.strip() for n in names.split(",")} - exported[target]
            assert not missing, f"{p.name} imports {missing} that {source} does not export"
