"""Rolling, chronological CI transition benchmark. Run with python -m ml.benchmark."""

import argparse
import csv
from collections import defaultdict
import json
from pathlib import Path

import numpy as np
from scipy.optimize import minimize
from scipy.special import expit
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, precision_recall_fscore_support
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier


def read_cycles(path):
    cycles = defaultdict(dict)
    with path.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream, delimiter=";"):
            c, name, y = int(row["Cycle"]), row["Name"], int(row["Verdict"])
            if y not in (0, 1) or not name:
                raise ValueError("Invalid verdict or test name")
            cycles[c][name] = max(y, cycles[c].get(name, 0))
    return dict(sorted(cycles.items()))


def examples(cycles):
    """One graph per prediction time. Nodes are tests passing at t-1."""
    history = defaultdict(dict)
    samples = []
    for t in sorted(cycles):
        names = sorted(n for n, y in cycles.get(t - 1, {}).items() if y == 0)
        if names:
            features = []
            for n in names:
                past = history[n]
                vals = list(past.values())
                rates = [sum(vals[-k:]) / len(vals[-k:]) for k in (3, 10, 30)]
                last = next((c for c in reversed(past) if past[c]), None)
                features.append([np.log1p(len(vals)), np.mean(vals), *rates,
                                 min(60, t - last) if last else 61,
                                 np.mean(list(cycles[t - 1].values()))])
            # Weighted edges measure shared failures during the past 30 cycles.
            failed = np.array([[history[n].get(i, 0) for i in range(t - 30, t)]
                               for n in names], dtype=float)
            edges = failed @ failed.T
            np.fill_diagonal(edges, 0)
            edges /= np.maximum(1, edges.sum(axis=1, keepdims=True))
            x = np.array(features)
            neighbor = edges @ x
            for n, own, nearby in zip(names, x, neighbor):
                if n in cycles[t]:
                    samples.append((t, n, own, nearby, cycles[t][n]))
        for name, y in cycles[t].items():
            history[name][t] = y
    return samples


def graph_scores(x, neighbors, labels, train, export=None):
    """Train a graph model with one GraphSAGE-style aggregation layer and a binary readout."""
    z = np.column_stack((x, neighbors))
    scaler = StandardScaler().fit(z[train])
    z = scaler.transform(z)
    z = np.column_stack((z, np.ones(len(z))))
    a, y = z[train], labels[train]
    hidden = 12
    cut = a.shape[1] * hidden

    def forward(inputs, theta):
        h = np.tanh(inputs @ theta[:cut].reshape(-1, hidden))
        return h, h @ theta[cut:-1] + theta[-1]

    def loss(theta):
        h, logits = forward(a, theta)
        err = (expit(logits) - y) / len(y)
        dh = err[:, None] * theta[cut:-1] * (1 - h**2)
        grad = np.r_[(a.T @ dh).ravel(), h.T @ err, err.sum()]
        value = np.mean(np.logaddexp(0, logits) - y * logits)
        return value + 0.0005 * (theta @ theta), grad + 0.001 * theta

    start = np.random.default_rng(42).normal(0, 0.1, cut + hidden + 1)
    fit = minimize(loss, start, jac=True, method="L-BFGS-B", options={"maxiter": 2000, "ftol": 1e-7})
    if not fit.success:
        raise ValueError(f"Graph optimization failed: {fit.message}")
    if export:
        params = dict(mean=scaler.mean_.tolist(), scale=scaler.scale_.tolist(),
                      layer=fit.x[:cut].reshape(-1, hidden).tolist(),
                      readout=fit.x[cut:-1].tolist(), bias=float(fit.x[-1]))
        export.write_text(json.dumps(params, indent=2) + "\n", encoding="utf8")
    return expit(forward(z, fit.x)[1])


def metrics(t, y, scores):
    """Apply a ranking budget of one fifth per cycle, breaking ties by sorted test ID."""
    chosen = np.zeros(len(y), dtype=int)
    for c in np.unique(t):
        idx = np.flatnonzero(t == c)
        order = np.argsort(-scores[idx], kind="stable")
        chosen[idx[order[:int(np.ceil(len(idx) / 5))]]] = 1
    p, r, f, _ = precision_recall_fscore_support(y, chosen, average="binary", zero_division=0)
    return dict(precision=float(p), recall=float(r), f1=float(f),
                average_precision=float(average_precision_score(y, scores)),
                selected=int(chosen.sum()), caught=int(y @ chosen))


def run(cycles, export=None):
    """Split CI data by cycle into 60% training, 20% validation and 20% test windows."""
    rows = examples(cycles)
    if not rows:
        raise ValueError("No eligible transitions")
    t, names, x, near, y = map(np.array, zip(*rows))
    keys = sorted(cycles)
    first, second = keys[int(.6 * len(keys))], keys[int(.8 * len(keys))]
    masks = {"train": t < first, "validation": (t >= first) & (t < second), "test": t >= second}
    counts = {}
    for name, mask in masks.items():
        if len(np.unique(y[mask])) < 2:
            raise ValueError(f"Need both classes in {name}")
        counts[name] = dict(first=int(t[mask].min()), last=int(t[mask].max()),
                            pairs=int(mask.sum()), failures=int(y[mask].sum()))
    train = masks["train"]
    scaled = StandardScaler().fit(x[train]).transform(x)
    predictions = {"recent_rate": x[:, 3], "graph": graph_scores(x, near, y, train, export)}
    models = {
        "logistic": LogisticRegression(max_iter=500),
        "forest": RandomForestClassifier(n_estimators=120, min_samples_leaf=12, random_state=42),
        "xgboost": XGBClassifier(n_estimators=80, learning_rate=.05, max_depth=3,
                                 random_state=42, n_jobs=1),
    }
    for name, model in models.items():
        model.fit(scaled[train], y[train])
        predictions[name] = model.predict_proba(scaled)[:, 1]

    def evaluate(mask):
        return {k: metrics(t[mask], y[mask], scores[mask]) for k, scores in predictions.items()}

    validation = evaluate(masks["validation"])
    winner = max(validation, key=lambda k: (validation[k]["recall"], validation[k]["average_precision"]))
    return dict(counts=counts, validation=validation, selected_on_validation=winner,
                test=evaluate(masks["test"]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("--export-graph", type=Path)
    args = parser.parse_args()
    print(json.dumps(run(read_cycles(args.csv), args.export_graph), indent=2))
