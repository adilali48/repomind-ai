"""Chronological ranking of Python paths touched by fix-labeled commits."""

from collections import defaultdict
from itertools import groupby
import json
from pathlib import Path

import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score
from xgboost import XGBClassifier

HERE = Path(__file__).parent
FEATURES = ["touch_rate", "recent_five", "reciprocal_age", "fix_share", "last_commit"]


def batches(commits):
    """Yield historical candidates in path order before applying each observation."""
    seen = defaultdict(list)
    fixes = defaultdict(int)
    for _, tied in groupby(enumerate(commits), key=lambda pair: pair[1]["time"]):
        simultaneous = list(tied)
        i = simultaneous[0][0]
        history = []
        for path in sorted(seen):
            touches = seen[path]
            x = [len(touches) / (i - touches[0]),
                 sum(i - n <= 5 for n in touches[-5:]) / 5,
                 1 / (i - touches[-1]), fixes[path] / len(touches),
                 int(touches[-1] == i - 1)]
            history.append((path, x))
        # Tied targets see the same past. Apply changes only after scoring all.
        for _, commit in simultaneous:
            paths = set(commit["files"])
            yield [(path, x, int(commit["fix"] and path in paths)) for path, x in history]
        for j, commit in simultaneous:
            for path in set(commit["files"]):
                seen[path].append(j)
                fixes[path] += int(commit["fix"])


def arrays(groups):
    rows = [row for group in groups for row in group]
    return np.array([r[1] for r in rows], dtype=float), np.array([r[2] for r in rows])


def evaluate(y, scores, groups):
    """Select the top fifth separately for each target commit, ties by path."""
    hits = selected = offset = 0
    for group in groups:
        end = offset + len(group)
        k = (len(group) + 4) // 5
        top = np.argsort(-scores[offset:end], kind="stable")[:k]
        hits += int(y[offset:end][top].sum())
        selected += k
        offset = end
    total = int(y.sum())
    return dict(caught=hits, selected=selected, recall=hits / total if total else None,
                precision=hits / selected if selected else None,
                average_precision=float(average_precision_score(y, scores)) if total else None)


def benchmark(commits):
    if len({c["sha"] for c in commits}) != len(commits) or any(
            a["time"] > b["time"] for a, b in zip(commits, commits[1:])):
        raise ValueError("Expected unique commits with nondecreasing timestamps")
    cut = len(commits) * 7 // 10
    while cut and commits[cut-1]["time"] == commits[cut]["time"]:
        cut -= 1
    groups = list(batches(commits))
    train_x, train_y = arrays(groups[:cut])
    test_x, test_y = arrays(groups[cut:])
    positives = int(train_y.sum())
    if not 0 < positives < len(train_y) or not len(test_y):
        raise ValueError("Need both training classes and nonempty evaluation rows")
    estimators = {
        "Logistic regression": LogisticRegression(class_weight="balanced", max_iter=500),
        "Random forest": RandomForestClassifier(n_estimators=150, max_depth=5,
            min_samples_leaf=5, class_weight="balanced", n_jobs=1, random_state=42),
        "XGBoost": XGBClassifier(n_estimators=60, max_depth=3, learning_rate=.06,
            tree_method="hist", scale_pos_weight=(len(train_y)-positives)/positives,
            random_state=42, n_jobs=1),
    }
    scores = {"Recency": test_x[:, 2]}
    for name, model in estimators.items():
        model.fit(train_x, train_y)
        scores[name] = model.predict_proba(test_x)[:, 1]
    return dict(start=commits[0]["sha"], end=commits[-1]["sha"],
                train_commits=cut, test_commits=len(commits)-cut,
                train_rows=len(train_y), train_positives=positives,
                test_rows=len(test_y), test_positives=int(test_y.sum()),
                metrics={name: evaluate(test_y, pred, groups[cut:]) for name, pred in scores.items()})


def run():
    histories = json.loads((HERE / "file_history.json").read_text(encoding="utf8"))
    return {repo: benchmark(commits) for repo, commits in histories.items()}


if __name__ == "__main__":
    print(json.dumps(run(), indent=2, allow_nan=False))
