"""Failures that must block a guest-to-reference comparison."""
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import cross_check as gate
from verify_rejected_emission import verify


class GateTests(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.source = self.root / "sample.atto"
        self.source.write_text("pub fnc main() -> int { return 42; }")
        self.expected = gate.inventory(self.source, "java", "a" * 40)
        self.row = dict(function="main", compilerGitSha="a" * 40, backend="java",
                        sourcePath=str(self.source), fails=False, mirUnavailable=None,
                        local=dict(verdict="accept"), canonical=dict(verdict="accept"),
                        **{"class": "AGREE"})
        self.summary = dict(level="L3-cross-check", records=1, failures=0, counts={"AGREE": 1},
                            requireMir=True, requireAgreement=True, sourceInventoryChecked=True,
                            allowStricter=False)

    def graph(self, name, diagnostic, *rows):
        return gate.verify_graph([*rows, dict(summary=self.summary)], self.expected, name, diagnostic)

    def test_returned_view_conflict_and_positional_syntax_use_independent_categories(self):
        self.assertEqual(gate.CONTRACT["fail_escape"], "E_LIFETIME_ESCAPE")
        self.assertEqual(gate.CONTRACT["fail_positional"], "E_LIFETIME_BINDING")
        for backend in gate.ERRORS:
            with self.subTest(backend=backend):
                escape = gate.named_diagnostic(backend, "fail_escape")
                self.assertIn("BORROW", escape)
                self.assertNotIn("E_LIFETIME_ESCAPE", escape)
                positional = gate.named_diagnostic(backend, "fail_positional")
                self.assertIn("NET_NOMINAL_LIFETIME" if backend == "net" else "E_SYNTAX", positional)
                self.assertEqual(gate.named_diagnostic(backend, "left"), None)
                for name, diagnostic in [("fail_escape", escape), ("fail_positional", positional)]:
                    self.assertIn(name, gate.EARLY)
                    record = dict(sha256=gate.sha(self.source), check=1, run=1)
                    for key in ["check", "run"]:
                        (self.root / (key + ".stderr")).write_text(diagnostic)
                    gate.validate_process(record, self.source, self.root, diagnostic, 42)
                    for key in ["check", "run"]:
                        (self.root / (key + ".stderr")).write_text("unrelated parser failure")
                    with self.assertRaises(ValueError):
                        gate.validate_process(record, self.source, self.root, diagnostic, 42)

    def test_complete_inventory(self):
        self.assertEqual(self.graph("pass", None, self.row), 1)
        for bad in [[], [self.row, self.row], [dict(self.row, function="other")],
                    [dict(self.row, compilerGitSha="b" * 40)], [dict(self.row, backend="net")],
                    [dict(self.row, mirUnavailable="unsupported")]]:
            with self.assertRaises(ValueError):
                self.graph("pass", None, *bad)

    def test_require_strict_flags(self):
        for flag in ["requireMir", "requireAgreement", "sourceInventoryChecked", "allowStricter"]:
            with patch.dict(self.summary, {flag: not self.summary[flag]}), self.assertRaises(ValueError):
                self.graph("pass", None, self.row)

    def test_equivalent_rejection_required(self):
        row = dict(self.row, local={"verdict": "reject"},
                   canonical={"verdict": "reject", "code": "E_SUSPEND_WITH_LIVE_LOAN",
                              "class": "SEMANTIC"})
        self.assertEqual(self.graph("fail_sleep", "loan", row), 1)
        with self.assertRaises(ValueError):
            self.graph("fail_move", "move", row)
        with self.assertRaises(ValueError):
            self.graph("pass", None, row)
        with self.assertRaises(ValueError):
            self.graph("fail_sleep", "loan", self.row)
        row["canonical"]["class"] = "ADAPTER"
        with self.assertRaises(ValueError):
            self.graph("fail_sleep", "loan", row)

    def test_actual_process_gates(self):
        record = dict(sha256=gate.sha(self.source), check=1, run=1)
        for key in ["check", "run"]:
            (self.root / (key+".stderr")).write_text("E_MOVED")
        gate.validate_process(record, self.source, self.root, "E_MOVED", 42)
        for altered in [dict(record, check=2), dict(record, run=0), dict(record, sha256="stale")]:
            with self.assertRaises(ValueError):
                gate.validate_process(altered, self.source, self.root, "E_MOVED", 42)
        with self.assertRaises(ValueError):
            gate.validate_process(record, self.source, self.root, "E_BORROW", 42)

    def test_transferred_emitter_receipt_is_revalidated_against_collection(self):
        collector = self.root / "collector"
        original = collector / self.source.stem
        original.mkdir(parents=True)
        exporter = [str(self.root / "native-compiler")]
        with patch("subprocess.run", return_value=subprocess.CompletedProcess([], 1, b"", b"E_MOVED")):
            receipt = verify("llvm", exporter, self.source, "E_MOVED", original)
        import shutil
        copied = self.root / "new-reference-receipts" / self.source.stem
        shutil.copytree(original, copied)
        collection = dict(collector_root=str(collector.resolve()), exporter=exporter)
        args = SimpleNamespace(backend="llvm")
        gate.validate_emitter_rejection(args, copied, self.source, "E_MOVED", collection)
        for change in [dict(exit=True), dict(stdout_bytes=False), dict(source_changed=True),
                       dict(command=["fictional-test-only-emitter"]), dict(cwd=str(copied)),
                       dict(artifacts=None), dict(artifacts={}), dict(source_sha256="wrong"),
                       dict(command=[*exporter, "--emit-nominal-llvm-v1", str(self.source.resolve()),
                                     "-o", str(self.root / "other.ll")])]:
            (copied / "direct-emit.json").write_text(json.dumps(dict(receipt, **change)))
            with self.subTest(change=change), self.assertRaises(ValueError):
                gate.validate_emitter_rejection(args, copied, self.source, "E_MOVED", collection)
        (copied / "direct-emit.json").write_text(json.dumps(receipt))
        (copied / "direct-emission" / "empty.o").touch()
        with self.assertRaises(ValueError):
            gate.validate_emitter_rejection(args, copied, self.source, "E_MOVED", collection)

    def test_empty_file_or_object_bytes_invalidate_emitter_rejection(self):
        for index, (stdout, file) in enumerate([(b"object", False), (b"", True)]):
            directory = self.root / str(index)
            directory.mkdir()

            def fake(command, cwd, **kwargs):
                if file:
                    (cwd / "guest.ll").touch()
                return subprocess.CompletedProcess(command, 1, stdout, b"E_MOVED")

            with patch("subprocess.run", side_effect=fake), self.assertRaises(ValueError):
                verify("llvm", ["compiler"], self.source, "E_MOVED", directory)


if __name__ == "__main__":
    unittest.main()
