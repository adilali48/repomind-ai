from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from repomind import compare


class GitTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "user.name", "Test")

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root)

    def commit(self, files):
        for name, source in files.items():
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            if source is None:
                path.unlink()
            else:
                path.write_text(source, encoding="utf8")
        self.git("add", "-A")
        self.git("-c", "commit.gpgsign=false", "commit", "-qm", "fixture")

    def diff(self):
        return compare(self.root, "HEAD~1", "HEAD")

    def test_shared_test_and_dirty_worktree(self):
        self.commit({"a.py": "", "b.py": "", "test_both.py": "import a, b"})
        self.commit({"a.py": "x=1", "b.py": "y=1"})
        dirty = self.root / "test_both.py"
        dirty.write_text("broken (")
        result = self.diff()
        self.assertEqual(result["suggested_tests"], ["test_both.py"])
        for file in ("a.py", "b.py"):
            self.assertEqual(result["changes"][file]["head"]["test_both.py"],
                             [file, "test_both.py"])
        self.assertEqual(result["warnings"], [])
        self.assertEqual(dirty.read_text(), "broken (")

    def test_deleted_module_and_test(self):
        self.commit({"a.py": "", "api.py": "import a", "test_api.py": "import api",
                     "test_removed.py": "import a"})
        self.commit({"a.py": None, "test_removed.py": None})
        result = self.diff()
        change = result["changes"]["a.py"]
        self.assertEqual(change["base"]["test_api.py"], ["a.py", "api.py", "test_api.py"])
        self.assertEqual(change["head"], {})
        self.assertEqual(result["suggested_tests"], ["test_api.py"])

    def test_rename(self):
        self.commit({"old.py": "x=1", "test_old.py": "import old", "test_new.py": "import new"})
        self.commit({"new.py": "x=1", "old.py": None})
        result = self.diff()
        self.assertEqual(result["changes"]["old.py"]["status"], "deleted")
        self.assertEqual(result["changes"]["new.py"]["status"], "added")
        self.assertEqual(result["suggested_tests"], ["test_new.py", "test_old.py"])

    def test_import_root(self):
        self.commit({"src/a.py": "", "src/test_a.py": "import a"})
        self.commit({"src/a.py": "x=1", "outside.py": ""})
        result = compare(self.root / "src", "HEAD~1", "HEAD")
        self.assertEqual(list(result["changes"]), ["a.py"])
        self.assertEqual(result["suggested_tests"], ["test_a.py"])

    def test_no_python_changes(self):
        self.commit({"a.py": ""})
        self.commit({"README.md": "a"})
        self.assertEqual(self.diff()["changes"], {})

    def test_changed_test_and_warning(self):
        self.commit({"a.py": ""})
        self.commit({"a.py": "def (", "test_a.py": ""})
        result = self.diff()
        self.assertTrue(result["warnings"][0].startswith("head: a.py"))
        self.assertEqual(result["suggested_tests"], ["test_a.py"])

    def test_invalid_ref(self):
        proc = subprocess.run([sys.executable, "repomind.py", str(self.root),
                               "--base", "missing"], capture_output=True)
        self.assertEqual(proc.returncode, 2)
        self.assertNotIn(b"Traceback", proc.stderr)
