import json
from pathlib import Path
import subprocess
import tempfile
import unittest

from dataset import load_evidence, mine, split


class DatasetTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.git("init", "-q")
        self.git("config", "user.name", "Test")
        self.git("config", "user.email", "test@example.invalid")
        self.first = self.commit("start", {"core.py": "x=1", "api.py": "import core",
                                           "test_api.py": "import api", "test_other.py": ""})

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root).decode().strip()

    def commit(self, message, changes):
        for name, content in changes.items():
            path = self.root / name
            if content is None:
                path.unlink()
            else:
                path.write_text(content, encoding="utf8")
        self.git("add", "-A")
        self.git("-c", "commit.gpgsign=false", "commit", "-qm", message)
        return self.git("rev-parse", "HEAD")

    def rows(self, evidence=None):
        return list(mine(self.root, "HEAD", 20, evidence or {}))

    def test_label_requires_baseline_and_observation(self):
        sha = self.commit("fix typo", {"core.py": "x=2"})
        self.assertTrue(all(r["label"] is None for r in self.rows()))
        rows = self.rows({(self.first, sha, "test_api.py"): ("pass", "fail"),
                          (self.first, sha, "test_other.py"): ("fail", "fail")})
        self.assertEqual([r["label"] for r in rows], [1, None])
        self.assertEqual(rows[0]["features"]["hops_after"], 2)
        self.assertEqual(rows[1]["features"]["hops_after"], -1)
        self.assertEqual(rows[0]["features"]["lines_removed"], 1)

    def test_future_commits_do_not_change_past_features(self):
        self.commit("bugfix", {"core.py": "x=2"})
        first = self.rows()
        self.commit("change", {"core.py": "if True: x=3"})
        rows = self.rows()
        self.assertEqual(first, rows[:2])
        self.assertEqual([r["features"]["prior_fix_touches"] for r in rows], [0, 0, 1, 1])
        self.assertEqual(rows[-1]["features"]["decision_nodes_after"], 1)

    def test_deletion_and_changed_tests(self):
        self.commit("docs", {"notes.md": "text"})
        self.commit("delete", {"core.py": None, "test_other.py": "import api",
                               "test_added.py": "import api"})
        row, = self.rows()
        self.assertEqual(row["test"], "test_api.py")
        self.assertEqual(row["features"]["hops_before"], 2)
        self.assertEqual(row["features"]["hops_after"], -1)

    def test_split_by_commit(self):
        for n in range(3):
            self.commit("edit", {"core.py": f"x={n+10}"})
        rows = self.rows()
        self.assertEqual(list(split(rows).values()), ["train", "validation", "test"])
        self.assertEqual(set(split(rows[:4]).values()), {"pilot"})

    def test_conflict_rejected(self):
        path = self.root / "results.jsonl"
        obj = dict(base="a", commit="b", test="test_x.py", before="pass")
        path.write_text("\n".join(json.dumps(dict(obj, after=s)) for s in ["pass", "fail"]))
        with self.assertRaises(ValueError):
            load_evidence(path)
