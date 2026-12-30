import json
from pathlib import Path
import tempfile
import unittest

import numpy as np

from ml.benchmark import examples, graph_scores, metrics, read_cycles, run
from ml.rank import graph_score, rank


class BenchmarkTests(unittest.TestCase):
    def test_aggregate_retries(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "sample.csv"
            path.write_text("Name;Verdict;Cycle\na;1;1\na;0;1\na;0;2\n")
            self.assertEqual(read_cycles(path), {1: {"a": 1}, 2: {"a": 0}})

    def test_no_missing_or_previous_failures(self):
        rows = examples({1: {"a": 1, "b": 0}, 2: {"a": 0}, 4: {"a": 1}})
        self.assertEqual(rows, [])

    def test_future_and_target_do_not_change_features(self):
        history = {1: {"a": 1, "b": 1}, 2: {"a": 0, "b": 0}}
        a = examples({**history, 3: {"a": 0}})[0]
        b = examples({**history, 3: {"a": 1, "b": 1}, 4: {"a": 0}})[0]
        for i in [2, 3]:
            np.testing.assert_equal(a[i], b[i])
        self.assertNotEqual(a[4], b[4])
        self.assertGreater(a[3].sum(), 0)

    def test_budget_per_cycle(self):
        result = metrics(np.array([1, 1, 2]), np.array([1, 0, 1]), np.array([.4, .6, .1]))
        self.assertEqual((result["selected"], result["caught"]), (2, 1))

    def test_ranking_requires_previous_pass(self):
        history = {1: {"a": 0, "b": 1}, 2: {"a": 0, "b": 0, "c": 1}}
        self.assertEqual([r["test"] for r in rank(history)], ["b", "a"])

    def test_export_matches_scores(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "params.json"
            x = np.arange(40).reshape(10, 4)
            near = x[::-1]
            y = np.arange(10) % 2
            scores = graph_scores(x, near, y, np.arange(10) < 8, path)
            params = json.loads(path.read_text())
            restored = [graph_score(a, b, params) for a, b in zip(x, near)]
            np.testing.assert_allclose(scores, restored)

    def test_rejects_single_class(self):
        with self.assertRaises(ValueError):
            run({i: {"a": 0} for i in range(20)})
