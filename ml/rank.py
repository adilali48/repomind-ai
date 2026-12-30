"""Rank tests for the next cycle using only completed history."""

import argparse
import json
from pathlib import Path

import numpy as np
from scipy.special import expit

from ml.benchmark import examples, read_cycles


def graph_score(own, nearby, params):
    scaled = (np.r_[own, nearby] - params["mean"]) / params["scale"]
    hidden = np.tanh(np.r_[scaled, 1] @ params["layer"])
    return float(expit(hidden @ params["readout"] + params["bias"]))


def rank(cycles, params=None):
    if not cycles:
        raise ValueError("Empty history")
    target = max(cycles) + 1
    # Only the candidate names are needed. No future verdict enters a feature.
    candidates = {name: None for name, verdict in cycles[target - 1].items() if not verdict}
    rows = examples({**cycles, target: candidates})
    result = []
    for t, name, x, near, _ in rows:
        if t == target:
            score = graph_score(x, near, params) if params else float(x[3])
            result.append(dict(test=name, score=score))
    return sorted(result, key=lambda r: (-r["score"], r["test"]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("--graph", type=Path, help="Optional trained graph weights")
    parser.add_argument("--top", type=int, default=10)
    args = parser.parse_args()
    if args.top < 1:
        parser.error("--top must be positive")
    model = json.loads(args.graph.read_text(encoding="utf8")) if args.graph else None
    print(json.dumps(rank(read_cycles(args.csv), model)[:args.top], indent=2))
