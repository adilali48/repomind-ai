"""Local change impact analysis for Python import roots."""

import argparse
import ast
from collections import defaultdict, deque
from importlib.util import resolve_name
import json
import os
from pathlib import Path
import tokenize

IGNORE = {"venv", "node_modules", "build", "dist", "__pycache__"}


def sources(root):
    """Map dotted names to relative paths without following symlinks."""
    modules = {}
    for folder, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in IGNORE]
        for name in names:
            file = Path(folder) / name
            if not name.endswith(".py") or file.is_symlink() or not file.is_file():
                continue
            rel = file.relative_to(root)
            parts = rel.with_suffix("").parts
            if parts[-1] == "__init__":
                parts = parts[:-1]
            if not parts or not all(p.isidentifier() for p in parts):
                continue
            key = ".".join(parts)
            if key in modules:
                raise ValueError(f"Ambiguous module {key} in {root}")
            modules[key] = rel.as_posix()
    return modules


def imports(tree, package):
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                yield alias.name
        elif isinstance(node, ast.ImportFrom):
            try:
                base = resolve_name("." * node.level + (node.module or ""), package)
            except ImportError:
                continue
            yield base
            for alias in node.names:
                yield f"{base}.{alias.name}"


def scan(root):
    modules = sources(root)
    graph = {}
    warnings = []
    for key, path in sorted(modules.items()):
        graph[path] = set()
        try:
            with tokenize.open(root / path) as source:
                tree = ast.parse(source.read(), filename=path)
        except (OSError, SyntaxError, UnicodeError) as error:
            warnings.append(f"{path}: {error}")
            continue
        package = key if path.endswith("/__init__.py") else key.rpartition(".")[0]
        for target in imports(tree, package):
            # Importing a submodule also loads its parent packages.
            while target:
                if target in modules and target != key:
                    graph[path].add(modules[target])
                target = target.rpartition(".")[0]
    return graph, warnings


def impact(graph, changed):
    """Find one shortest explanation per dependent via reverse BFS."""
    reverse = defaultdict(set)
    for file, dependencies in graph.items():
        for dependency in dependencies:
            reverse[dependency].add(file)
    paths = {changed: [changed]}
    pending = deque([changed])
    while pending:
        current = pending.popleft()
        for caller in sorted(reverse[current]):
            if caller not in paths:
                paths[caller] = paths[current] + [caller]
                pending.append(caller)
    del paths[changed]
    return paths


def analyze(root, changed):
    graph, warnings = scan(Path(root))
    changed = Path(changed).as_posix()
    if changed not in graph:
        raise ValueError(f"File not indexed: {changed}. Use a path relative to the import root.")
    paths = impact(graph, changed)
    tests = [p for p in paths if Path(p).name.startswith("test_") or p.endswith("_test.py")]
    return {
        "changed": changed,
        "imports": {p: sorted(deps) for p, deps in graph.items()},
        "paths": paths,
        "suggested_tests": tests,
        "warnings": warnings,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="Python import root")
    parser.add_argument("--changed", required=True, help="Relative Python file path")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    try:
        report = analyze(args.root, args.changed)
    except ValueError as exc:
        parser.error(str(exc))
    if args.json:
        print(json.dumps(report, indent=2))
        return
    for warning in report["warnings"]:
        print("Incomplete analysis:", warning)
    print(f"{len(report['imports'])} modules | {len(report['paths'])} potential dependents")
    for chain in report["paths"].values():
        print(" -> ".join(chain))
    print("Suggested tests:", ", ".join(report["suggested_tests"]) or "none found")


if __name__ == "__main__":
    main()
