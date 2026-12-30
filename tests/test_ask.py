import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from ask import Assistant


class AssistantTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        (self.root / "billing.py").write_text(
            "raise RuntimeError()\n\ndef subtotal(qty):\n    return qty * 3\n")
        (self.root / "api.py").write_text(
            "from billing import subtotal\n\nasync def buy():\n    return subtotal(2)\n")
        (self.root / "test_api.py").write_text("import api")
        self.bot = Assistant(self.root)

    def test_sources_and_import_neighbor(self):
        r = self.bot.ask("Where is subtotal defined?")
        self.assertEqual(r["sources"][0]["location"], "billing.py:3-4")
        self.assertEqual(r["sources"][1]["symbol"], "buy")
        self.assertIn("return qty * 3", r["sources"][0]["snippet"])
        self.assertIn("buy [2]", r["answer"])

    def test_paths(self):
        r = self.bot.ask("billing.py change ho to kon se tests run karun?")
        self.assertEqual(r["suggested_tests"], ["test_api.py"])
        self.assertEqual(r["paths"]["test_api.py"], ["billing.py", "api.py", "test_api.py"])

    def test_scoped_definition(self):
        r = self.bot.ask("Where is buy in api.py?")
        self.assertEqual(r["sources"][0]["symbol"], "buy")

    def test_basename_collision(self):
        for pkg in ("one", "two"):
            (self.root / pkg).mkdir()
            (self.root / pkg / "util.py").write_text("pass")
        r = Assistant(self.root).ask("util.py")
        self.assertEqual(r["matches"], ["one/util.py", "two/util.py"])

    def test_syntax_error(self):
        (self.root / "bad.py").write_text("def (")
        self.assertTrue(Assistant(self.root).ask("subtotal")["warnings"])

    @patch("ask.HTTPConnection")
    def test_offline_default_and_unknown(self, client):
        self.bot.ask("subtotal")
        self.assertFalse(self.bot.ask("undefined_xyz", model="test")["sources"])
        client.assert_not_called()

    @patch("ask.HTTPConnection")
    def test_citation_guard(self, client):
        response = client.return_value.getresponse.return_value
        response.status = 200
        for content in ("No source", "Invalid [99]", "Invalid [0]", "See [1]"):
            response.read.return_value = json.dumps({"choices": [{"message": {"content": content}}]})
            r = self.bot.ask("subtotal", model="demo")
            self.assertEqual(r["mode"], "local-model" if content == "See [1]" else "static")
        client.assert_called_with("127.0.0.1", 11434, timeout=60)

    @patch("ask.HTTPConnection")
    def test_model_unavailable(self, client):
        client.return_value.request.side_effect = ConnectionRefusedError()
        r = self.bot.ask("subtotal", model="absent")
        self.assertEqual(r["mode"], "static")
        self.assertTrue(r["warnings"])

    def test_json_cli(self):
        out = subprocess.check_output([sys.executable, "ask.py", str(self.root), "buy", "--json"])
        self.assertEqual(json.loads(out)["sources"][0]["location"], "api.py:3-4")
