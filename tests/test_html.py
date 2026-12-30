import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest


class ReportTests(unittest.TestCase):
    def test_graph_data_and_overwrite_guard(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "report.html"
            cmd = [sys.executable, "repomind.py", "examples/shop", "--changed",
                   "pricing.py", "--html", str(path)]
            subprocess.run(cmd, capture_output=True, check=True)
            html = path.read_text(encoding="utf8")
            data = json.loads(html.split('id="data">')[1].split("</script>")[0])
            self.assertEqual(data["imports"]["checkout.py"], ["pricing.py"])
            self.assertNotIn("REPORT_DATA", html)
            self.assertEqual(subprocess.run(cmd, capture_output=True).returncode, 2)
            self.assertEqual(html, path.read_text(encoding="utf8"))

    def test_parse_warning_is_embedded(self):
        with TemporaryDirectory() as folder:
            path = Path(folder) / "report.html"
            (Path(folder) / "bad.py").write_bytes(b"# coding: fake\n")
            subprocess.run([sys.executable, "repomind.py", folder, "--changed",
                            "bad.py", "--html", str(path)], check=True, capture_output=True)
            html = path.read_text(encoding="utf8")
            self.assertIn("unknown encoding", html)
