"""Read-only change review for CI and local checkouts."""

import argparse
from pathlib import Path

from git_impact import git, resolve
from repomind import compare, is_test


def review(root, base, head):
    start = git(root, "merge-base", resolve(root, base), resolve(root, head)).decode().strip()
    return compare(root, start, head)


def summary(report):
    changes = report["changes"]
    tests = report["suggested_tests"]
    lines = ["## RepoMind · Python change review", "",
             f"Compared `{report['base'][:12]}` → `{report['head'][:12]}`.", "",
             f"**{len(changes)} changed modules · {len(report['dependents'])} other dependents"
             f" · {len(tests)} suggested tests**", ""]
    if report["warnings"]:
        lines.append(f"**Incomplete graph.** {len(report['warnings'])} parse warnings. Run the full suite.")
    if not changes:
        lines.append("No indexed Python changes found. Other languages and configuration files are outside this check.")
        return "\n".join(lines)
    lines.extend(["### Tests to run first", ""])
    lines.extend(f"- `{test}`" for test in tests[:40])
    if not tests:
        lines.append("No test imports these files through the indexed graph. Review integration coverage.")
    if len(tests) > 40:
        lines.append(f"Plus {len(tests) - 40} more test files.")
    lines.extend(["", "### Evidence by file", ""])
    for file, change in list(changes.items())[:40]:
        lines.append(f"- **{change['status']}** `{file}`")
        if is_test(file):
            continue
        paths = {}
        for side in ("head", "base"):
            for test, path in change[side].items():
                if test in tests and test not in paths:
                    paths[test] = (side, path)
        if not paths:
            lines.append("  - No surviving test path found. Check for missing regression tests.")
        for side, path in sorted(paths.values(), key=lambda p: len(p[1]))[:3]:
            lines.append(f"  - {side} graph · `{' → '.join(path)}`")
    if len(changes) > 40:
        lines.append(f"Plus {len(changes) - 40} more changed files.")
    lines.extend(["", "Static import analysis only. Run all checks before merging."])
    return "\n".join(lines)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--base", required=True)
    parser.add_argument("--head", default="HEAD")
    args = parser.parse_args()
    try:
        print(summary(review(args.root, args.base, args.head)))
    except ValueError as exc:
        parser.error(str(exc))
