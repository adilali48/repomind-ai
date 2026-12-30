from unittest import TestCase

from checkout import total


class CheckoutTests(TestCase):
    def test_multiple_items(self):
        self.assertEqual(total([(150, 2), (99, 1)]), 399)
