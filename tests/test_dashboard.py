import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from ask import Assistant
from dashboard import render


class DashboardTests(unittest.TestCase):
    def setUp(self):
        self.bot = Assistant(Path("examples/shop"))

    def test_snapshot(self):
        page = render(self.bot, "shop", "pricing.py")
        data = json.loads(page.split('id="payload" type="application/json">')[1].split("</script>")[0])
        self.assertEqual(data["imports"]["checkout.py"], ["pricing.py"])
        self.assertEqual(data["tests"], ["test_checkout.py"])
        self.assertEqual(data["selected"], "pricing.py")
        self.assertFalse(data["live"])
        self.assertNotIn("return unit_cents * quantity", page)

    def test_escaping(self):
        marker = "</script><script>alert(42)</script>"
        self.assertNotIn(marker, render(self.bot, marker))

    def test_invalid_selection(self):
        with self.assertRaises(ValueError):
            render(self.bot, "shop", "missing.py")

    def test_empty(self):
        with TemporaryDirectory() as root:
            with self.assertRaises(ValueError):
                render(Assistant(root), "empty")

    def test_source_export_requires_explicit_option(self):
        self.assertNotIn("return unit_cents * quantity", render(self.bot, "shop"))
        self.assertIn("return unit_cents * quantity", render(self.bot, "shop", include_context=True))

    def test_source_cannot_close_script(self):
        self.bot.items[0].body = "print('</script><script>alert(55)</script>')"
        page = render(self.bot, "shop", include_context=True)
        self.assertNotIn("</script><script>alert(55)", page)
