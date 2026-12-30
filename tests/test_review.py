import unittest
from review import summary


class ReviewTests(unittest.TestCase):
    def report(self, changes):
        return {"base": "a"*40, "head": "b"*40, "changes": changes,
                "suggested_tests": [], "warnings": [], "dependents": []}

    def test_deletion_preserves_old_paths(self):
        r = self.report({"a.py": {"status": "deleted", "head": {},
                                   "base": {"test_a.py": ["a.py", "test_a.py"]}}})
        r["suggested_tests"] = ["test_a.py"]
        self.assertIn("base graph · `a.py → test_a.py`", summary(r))

    def test_missing_edges(self):
        r = self.report({"a.py": {"status": "added", "head": {}, "base": {}}})
        r["warnings"] = ["bad source"]
        self.assertIn("Incomplete graph", summary(r))
        self.assertIn("No surviving test", summary(r))

    def test_other_languages(self):
        self.assertIn("No indexed Python changes", summary(self.report({})))
