import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from repomind import analyze, impact


class AnalysisTests(unittest.TestCase):
    def project(self, files, changed):
        with TemporaryDirectory() as folder:
            for name, source in files.items():
                path = Path(folder) / name
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(source, encoding="utf8")
            return analyze(folder, changed)

    def test_cli_demo(self):
        output = subprocess.check_output([
            sys.executable, "repomind.py", "examples/shop", "--changed", "pricing.py", "--json"
        ])
        report = json.loads(output)
        self.assertEqual(report["suggested_tests"], ["test_checkout.py"])
        self.assertEqual(report["paths"]["test_checkout.py"],
                         ["pricing.py", "checkout.py", "test_checkout.py"])

    def test_relative_imports(self):
        result = self.project({
            "pkg/__init__.py": "", "pkg/core.py": "raise RuntimeError()",
            "pkg/sub/api.py": "from .. import core as c",
            "other.py": "import os",
        }, "pkg/core.py")
        self.assertEqual(list(result["paths"]), ["pkg/sub/api.py"])

    def test_cycle_and_shortest_path(self):
        graph = {"a": {"c"}, "b": {"a"}, "c": {"a", "b"}, "d": set()}
        self.assertEqual(impact(graph, "a"), {"b": ["a", "b"], "c": ["a", "c"]})

    def test_broken_source(self):
        result = self.project({"a.py": "", "bad.py": "def ("}, "a.py")
        self.assertIn("bad.py", result["warnings"][0])

    def test_ignored_environment(self):
        result = self.project({"a.py": "", ".venv/b.py": "import a"}, "a.py")
        self.assertEqual(result["imports"], {"a.py": []})

    def test_missing_change(self):
        with self.assertRaises(ValueError):
            self.project({"a.py": ""}, "b.py")

    def test_package_init(self):
        result = self.project({"pkg/__init__.py": "", "pkg/core.py": "",
                               "api.py": "import pkg.core as core"}, "pkg/__init__.py")
        self.assertEqual(list(result["paths"]), ["api.py"])
