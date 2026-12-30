"""Build chronological, test-file-level examples from a local Git history."""

import argparse
import ast
from collections import Counter
from difflib import SequenceMatcher
import json
from pathlib import Path
import re

from git_impact import git, read_blobs, resolve, snapshot
from repomind import build_graph, index, is_test, reverse_graph

FIX = re.compile(r"\b(?:fix(?:es|ed|ing)?|bugfix|hotfix|regression)\b", re.I)
DECISIONS = (ast.If, ast.For, ast.AsyncFor, ast.While, ast.IfExp, ast.ExceptHandler,
             ast.comprehension, ast.match_case)


def load_evidence(path):
    results = {}
    if path is None:
        return results
    for line in path.read_text(encoding="utf8").splitlines():
        if not line.strip():
            continue
        row = json.loads(line)
        key = (row["base"], row["commit"], row["test"])
        pair = (row["before"], row["after"])
        if not all(x in ("pass", "fail", "unknown") for x in pair):
            raise ValueError(f"Invalid outcome for {key}")
        if key in results and results[key] != pair:
            raise ValueError(f"Conflicting results for {key}")
        results[key] = pair
    return results


def revision(root, sha):
    files = snapshot(root, sha)
    modules = index(files)
    blobs = read_blobs(root, {files[p][1] for p in modules.values()})
    data = {p: blobs[files[p][1]] for p in modules.values()}
    graph, warnings = build_graph(modules, data.__getitem__)
    if warnings:
        raise ValueError(f"Incomplete graph at {sha}: {warnings[0]}")
    return data, reverse_graph(graph)


def distances(reverse, changed):
    queue = sorted(changed.intersection(reverse.keys()))
    hops = dict.fromkeys(queue, 0)
    for file in queue:
        for caller in reverse[file]:
            if caller not in hops:
                hops[caller] = hops[file] + 1
                queue.append(caller)
    return hops


def features(old, new, changed):
    added = removed = decisions = 0
    for p in sorted(changed):
        a, b = old.get(p, b""), new.get(p, b"")
        diff = SequenceMatcher(None, a.splitlines(), b.splitlines(), autojunk=False)
        for tag, i, j, k, m in diff.get_opcodes():
            if tag != "equal":
                removed += j - i
                added += m - k
        decisions += sum(isinstance(n, DECISIONS) for n in ast.walk(ast.parse(b)))
    return {"files_changed": len(changed), "lines_added": added,
            "lines_removed": removed, "decision_nodes_after": decisions}


def mine(root, ref, limit, evidence):
    tip = resolve(root, ref)
    history = git(root, "rev-list", "--first-parent", f"--max-count={limit+1}", tip)
    commits = history.decode().splitlines()[::-1]
    if len(commits) < 2:
        raise ValueError("Need at least two commits")
    previous = revision(root, commits[0])
    prior_fixes = Counter()
    for base, commit in zip(commits, commits[1:]):
        current = revision(root, commit)
        old, reverse_old = previous
        new, reverse_new = current
        previous = current
        changed = {p for p in old.keys() | new.keys()
                   if not is_test(p) and old.get(p) != new.get(p)}
        if not changed:
            continue
        subject = git(root, "show", "-s", "--format=%s", commit).decode(errors="replace")
        hint = bool(FIX.search(subject))
        common = features(old, new, changed)
        common["prior_fix_touches"] = sum(prior_fixes[p] for p in changed)
        before = distances(reverse_old, changed)
        after = distances(reverse_new, changed)
        for test in sorted(old.keys() & new.keys()):
            if not is_test(test) or old[test] != new[test]:
                continue
            pair = evidence.get((base, commit, test), ("unknown", "unknown"))
            label = {("pass", "fail"): 1, ("pass", "pass"): 0}.get(pair)
            yield {
                "base": base, "commit": commit, "test": test, "fix_hint": hint,
                "features": {**common, "hops_before": before.get(test, -1),
                             "hops_after": after.get(test, -1)},
                "label": label,
            }
        if hint:
            prior_fixes.update(changed)


def split(rows):
    """Keep each first-parent commit together and reserve the newest groups."""
    order = list(dict.fromkeys(r["commit"] for r in rows))
    n = len(order)
    if n < 3:
        return {sha: "pilot" for sha in order}
    block = max(1, n // 5)
    names = ["train"] * (n - 2 * block) + ["validation"] * block + ["test"] * block
    return dict(zip(order, names))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--ref", default="HEAD")
    parser.add_argument("--limit", type=int, default=50)
    parser.add_argument("--evidence", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    if args.limit < 1:
        parser.error("Use a positive history limit")
    try:
        evidence = load_evidence(args.evidence)
        rows = list(mine(args.root, args.ref, args.limit, evidence))
        groups = split(rows)
        if not rows:
            parser.error("No eligible change/test pairs in this window")
        if evidence and not any(r["label"] is not None for r in rows):
            parser.error("No usable outcomes matched the selected history")
        with args.out.open("x", encoding="utf8") as output:
            for row in rows:
                row["split"] = groups[row["commit"]]
                print(json.dumps(row, sort_keys=True), file=output)
        print(f"{len(groups)} commits, {len(rows)} rows, labels {dict(Counter(r['label'] for r in rows))}")
    except (ValueError, OSError, KeyError, TypeError) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
