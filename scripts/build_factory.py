"""Write contracts/con_dao_factory.py from its template and the DAO source.

The factory deploys the DAO contract, so it has to carry its source. Run this
after every change to a contract; it also updates the hashes in
contract-bundle.json. Tests fail while anything is out of date.
"""

import ast
import hashlib
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTRACTS = ROOT / "contracts"
BUNDLE = ROOT / "contract-bundle.json"
TARGET = CONTRACTS / "con_dao_factory.py"
MARKER = '"DAO_SOURCE_GOES_HERE"'


def compact(source: str) -> str:
    """The same program without comments and docstrings, which cost storage in every DAO."""
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.FunctionDef)) and ast.get_docstring(node):
            node.body = node.body[1:]
    return ast.unparse(tree)


def render_factory() -> str:
    template = (ROOT / "scripts/factory_template.py").read_text()
    source = compact((CONTRACTS / "con_dao.py").read_text())
    lines = "\n".join(f"    {line!r}" for line in source.splitlines(keepends=True))
    return template.replace(MARKER, f"(\n{lines}\n)")


def render_bundle(factory: str) -> str:
    bundle = json.loads(BUNDLE.read_text())
    for entry in bundle["contracts"]:
        path = ROOT / entry["path"]
        source = factory if path == TARGET else path.read_text()
        entry["sha256"] = hashlib.sha256(source.encode()).hexdigest()
    return json.dumps(bundle, indent=2) + "\n"


def main():
    factory = render_factory()
    files = {TARGET: factory, BUNDLE: render_bundle(factory)}
    if "--check" not in sys.argv:
        for path, text in files.items():
            path.write_text(text)
    elif any(path.read_text() != text for path, text in files.items()):
        sys.exit("Out of date: run scripts/build_factory.py")


if __name__ == "__main__":
    main()
