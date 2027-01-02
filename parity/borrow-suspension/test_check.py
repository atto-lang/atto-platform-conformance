import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import check
import replay_java_mir as replay


class BorrowFixtureTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.source = Path(directory.name) / "example.atto"
        self.source.write_text("pub fnc main() -> int { return 42; }")

    def test_only_the_expected_rejection_counts(self):
        diagnostic = "E_LOAN_SUSPEND:"
        for status, error in ((0, diagnostic), (1, "parser error"), (-9, diagnostic),
                              (2, diagnostic), (None, ""), (1, diagnostic)):
            with self.subTest(status=status, error=error):
                with patch.object(check, "run", return_value={"status": status, "stderr": error}) as run:
                    row = check.evaluate(self.source, ["adapter"], diagnostic)
                self.assertEqual(row["ok"], status == 1 and error == diagnostic)
                run.assert_called_once_with(["adapter", "--check", str(self.source)])

    def test_a_successful_check_is_insufficient(self):
        for status in (0, 1, 42, None):
            with self.subTest(status=status):
                with patch.object(check, "run", side_effect=[{"status": 0}, {"status": status}]):
                    row = check.evaluate(self.source, ["adapter"], None)
                self.assertEqual(row["ok"], status == 42)

    def test_source_substitution_between_check_and_run(self):
        def change_source(_command):
            self.source.write_text("changed")
            return {"status": 0}
        with patch.object(check, "run", side_effect=change_source) as run:
            row = check.evaluate(self.source, ["adapter"], None)
        self.assertFalse(row["ok"])
        self.assertEqual(run.call_count, 1)

    def test_all_compilers_use_the_same_complete_inventory(self):
        expected = set(check.POSITIVE) | set(check.NATIVE)
        self.assertEqual({p.stem for p in (check.HERE / "fixtures").glob("*.atto")}, expected)
        for cases in check.ERRORS.values():
            self.assertEqual(set(cases), set(check.NATIVE))
            self.assertFalse(set(cases) & set(check.POSITIVE))

    def test_inventory_is_independent_of_the_exporter(self):
        inputs = sorted((check.HERE / "fixtures").glob("*.atto"))
        functions = [replay.inventory(path, "test")["sources"][0]["functions"] for path in inputs]
        self.assertEqual(sum(map(len, functions)), 23)
        for text in ("", "  fnc f() {}", "fnc f() {}\nfnc f() {}"):
            self.source.write_text(text)
            with self.assertRaises(ValueError):
                replay.inventory(self.source, "test")

    def test_missing_mir_receipt_is_never_agreement(self):
        expected = replay.inventory(self.source, "test")
        for content in ("", "bad", "{}", '{"summary":{"records":1}}'):
            self.source.write_text(content)
            self.assertFalse(replay.complete_receipt(self.source, expected))


if __name__ == "__main__":
    unittest.main()
