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


class FileRiskTests(unittest.TestCase):
    def test_targets_and_ties_use_only_the_past(self):
        from ml.file_risk import batches
        commits = [
            dict(time=1, files=["a"], fix=False),
            dict(time=2, files=["a", "b"], fix=True),
            dict(time=2, files=["c"], fix=False),
            dict(time=3, files=[], fix=False),
        ]
        groups = list(batches(commits))
        self.assertEqual(groups[0], [])
        self.assertEqual(groups[1][0][1], groups[2][0][1])
        self.assertEqual(groups[1][0][-1], 1)
        self.assertEqual(groups[2][0][-1], 0)
        self.assertEqual(len(groups[2]), 1)
        self.assertEqual(len(groups[3]), 3)
        self.assertEqual(groups[3][0][1][3], .5)

    def test_equal_budget_and_stable_ties(self):
        from ml.file_risk import evaluate
        m = evaluate(np.array([1, 0, 0, 1]), np.ones(4), [range(2), range(2)])
        self.assertEqual((m["selected"], m["caught"]), (2, 1))
        self.assertEqual(m["recall"], .5)

    def test_rejects_out_of_order_or_repeated_commits(self):
        from ml.file_risk import benchmark
        first = dict(sha="a", time=1)
        second = dict(sha="b", time=2)
        for rows in [[first, first], [second, first]]:
            with self.assertRaises(ValueError):
                benchmark(rows)

    def test_real_data_replay(self):
        from ml.file_risk import HERE, run as replay
        expected = json.loads((HERE / "file_results.json").read_text())
        results = replay()
        self.assertEqual(set(results), {"pandas-dev/pandas", "scikit-learn/scikit-learn"})
        for name, r in results.items():
            self.assertEqual(r["test_positives"], expected[name]["test_positives"])
            self.assertEqual((r["train_commits"], r["test_commits"]), (70, 30))
            self.assertEqual(len(r["metrics"]), 4)
            self.assertEqual(len({m["selected"] for m in r["metrics"].values()}), 1)
            for algorithm, m in r["metrics"].items():
                self.assertTrue(0 <= m["average_precision"] <= 1)
                self.assertEqual(m["recall"], m["caught"] / r["test_positives"])
