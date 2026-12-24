"""Write contracts/con_dao_factory.py from its template and the DAO source.

The factory deploys the DAO contract, so it has to carry its source. Run this
after every change to con_dao.py; tests fail while the two differ.
"""

import ast
import sys
from pathlib import Path

CONTRACTS = Path(__file__).resolve().parents[1] / "contracts"
TARGET = CONTRACTS / "con_dao_factory.py"
MARKER = '"DAO_SOURCE_GOES_HERE"'


def compact(source: str) -> str:
    """The same program without comments and docstrings, which cost storage in every DAO."""
    tree = ast.parse(source)
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.FunctionDef)) and ast.get_docstring(node):
            node.body = node.body[1:]
    return ast.unparse(tree)


def render() -> str:
    template = (Path(__file__).parent / "factory_template.py").read_text()
    source = compact((CONTRACTS / "con_dao.py").read_text())
    lines = "\n".join(f"    {line!r}" for line in source.splitlines(keepends=True))
    return template.replace(MARKER, f"(\n{lines}\n)")


if __name__ == "__main__":
    if "--check" in sys.argv:
        sys.exit(TARGET.read_text() != render() and "Run scripts/build_factory.py")
    TARGET.write_text(render())
