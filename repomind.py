"""Local change impact analysis for Python import roots."""

import argparse
import ast
from collections import defaultdict, deque
from importlib.util import resolve_name
import json
import os
from pathlib import Path
from git_impact import read_blobs, resolve, snapshot

IGNORE = {"venv", "node_modules", "build", "dist", "__pycache__"}


def sources(root):
    """Yield relative source paths without following symlinks."""
    for folder, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if not d.startswith(".") and d not in IGNORE]
        for name in names:
            file = Path(folder) / name
            if name.endswith(".py") and not file.is_symlink() and file.is_file():
                yield file.relative_to(root).as_posix()


def index(files):
    modules = {}
    for path in sorted(files):
        parts = Path(path).with_suffix("").parts
        if any(d in IGNORE or d.startswith(".") for d in parts[:-1]):
            continue
        if parts[-1] == "__init__":
            parts = parts[:-1]
        if not parts or not all(p.isidentifier() for p in parts):
            continue
        key = ".".join(parts)
        if key in modules:
            raise ValueError(f"Ambiguous module {key}: {modules[key]} and {path}")
        modules[key] = path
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
    return build_graph(index(sources(root)), lambda path: (root / path).read_bytes())


def build_graph(modules, read):
    graph = {}
    warnings = []
    for key, path in sorted(modules.items()):
        graph[path] = set()
        try:
            tree = ast.parse(read(path), filename=path)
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


def reverse_graph(graph):
    reverse = defaultdict(set)
    for file, dependencies in graph.items():
        for dependency in dependencies:
            reverse[dependency].add(file)
    return reverse


def impact(graph, changed):
    return walk_dependents(reverse_graph(graph), changed)


def walk_dependents(reverse, changed):
    """Find one shortest explanation per dependent via reverse BFS."""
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


def is_test(path):
    return Path(path).name.startswith("test_") or path.endswith("_test.py")


def compare(root, base, head, *, include_graphs=False):
    revisions = {"base": resolve(root, base), "head": resolve(root, head)}
    entries = {side: snapshot(root, sha) for side, sha in revisions.items()}
    modules = {side: index(files) for side, files in entries.items()}
    ids = {entries[side][path][1] for side in modules for path in modules[side].values()}
    blobs = read_blobs(root, ids)
    graphs, warnings = {}, []
    for side, names in modules.items():
        def read(path, files=entries[side]):
            return blobs[files[path][1]]

        graphs[side], errors = build_graph(names, read)
        warnings.extend(f"{side}: {error}" for error in errors)

    reverse = {side: reverse_graph(graph) for side, graph in graphs.items()}
    changes = {}
    affected = set()
    for path in sorted(graphs["base"].keys() | graphs["head"].keys()):
        if entries["base"].get(path) == entries["head"].get(path):
            continue
        if path not in graphs["base"]:
            status = "added"
        elif path not in graphs["head"]:
            status = "deleted"
        else:
            status = "modified"
        evidence = {side: walk_dependents(edges, path) for side, edges in reverse.items()}
        changes[path] = {"status": status, **evidence}
        for paths in evidence.values():
            affected.update(paths)

    current = (affected | set(changes)).intersection(graphs["head"])
    return {
        **({"graphs": {side: {p: sorted(edges) for p, edges in graph.items()}
                       for side, graph in graphs.items()}} if include_graphs else {}),
        **revisions, "changes": changes,
        "dependents": sorted(current.difference(changes)),
        "suggested_tests": sorted(p for p in current if is_test(p)),
        "warnings": warnings,
    }


def analyze(root, changed):
    graph, warnings = scan(Path(root))
    changed = Path(changed).as_posix()
    if changed not in graph:
        raise ValueError(f"File not indexed: {changed}. Use a path relative to the import root.")
    paths = impact(graph, changed)
    tests = [p for p in paths if is_test(p)]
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
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--base", help="Compare commits starting at this Git ref")
    parser.add_argument("--head", help="End ref (defaults to HEAD)")
    mode.add_argument("--changed", help="Relative Python file path")
    output = parser.add_mutually_exclusive_group()
    output.add_argument("--json", action="store_true")
    output.add_argument("--html", type=Path, help="Write a new offline graph report")
    args = parser.parse_args()
    try:
        if args.base is not None:
            report = compare(args.root, args.base, args.head or "HEAD", include_graphs=bool(args.html))
        elif args.head is not None:
            parser.error("--head requires --base")
        else:
            report = analyze(args.root, args.changed)
        if args.html:
            if args.html.suffix.lower() != ".html":
                parser.error("Use an .html output file")
            template = Path(__file__).with_name("graph.html").read_text(encoding="utf8")
            payload = json.dumps(report).replace("<", r"\u003c")
            with args.html.open("x", encoding="utf8") as stream:
                stream.write(template.replace("REPORT_DATA", payload))
            print("Graph written to", args.html)
            return
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    if args.json:
        print(json.dumps(report, indent=2))
        return
    for warning in report["warnings"]:
        print("Incomplete analysis:", warning)
    if "changes" in report:
        print(f"{len(report['changes'])} changed modules | {len(report['dependents'])} other dependents")
        for file, change in report["changes"].items():
            print(change["status"], file)
            for side in ("base", "head"):
                for chain in change[side].values():
                    print(f"  {side}:", " -> ".join(chain))
    else:
        print(f"{len(report['imports'])} modules | {len(report['paths'])} potential dependents")
        for chain in report["paths"].values():
            print(" -> ".join(chain))
    print("Suggested tests:", ", ".join(report["suggested_tests"]) or "none found")


if __name__ == "__main__":
    main()
