"""Only original compiler evidence may travel to a fresh reference machine."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from transfer import files_for, pack, unpack


class TransferTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.root = Path(work.name)
        self.src = self.root / "compiler"
        self.src.mkdir()
        self.cases = []
        self.scope = ("llvm", "c" * 40, "d" * 40)
        for i in range(36):
            source = self.root / f"guest{i}.atto"
            source.write_text(f"// {i}")
            self.cases.append(("ownership", source, "E_MOVED", 42))
            case = self.src / source.stem
            case.mkdir()
            (case / "direct-emission").mkdir()
            for f in files_for(source.stem, "llvm", True):
                (case / f).write_bytes(b"\xff\x00" if f == "run.stderr" else b"")
        mock = patch("transfer.corpus", return_value=self.cases)
        self.addCleanup(mock.stop)
        mock.start()

    def test_round_trip_omits_prepared_verdict(self):
        (self.src / "guest0" / "comparison.jsonl").write_text("spoof")
        dest = self.root / "compare"
        unpack(pack(self.src, *self.scope), dest, *self.scope)
        self.assertEqual((dest / "guest0" / "run.stderr").read_bytes(), b"\xff\x00")
        self.assertFalse((dest / "guest0" / "comparison.jsonl").exists())
        self.assertEqual(list((dest / "guest0" / "direct-emission").iterdir()), [])

    def test_refuses_missing_redirected_or_contaminated_receipts(self):
        first = self.src / "guest0"
        report = first / "report.jsonl"
        report.unlink()
        with self.assertRaises(ValueError):
            pack(self.src, *self.scope)
        report.symlink_to(first / "check")
        with self.assertRaises(ValueError):
            pack(self.src, *self.scope)
        report.unlink()
        report.touch()
        (first / "direct-emission" / "guest.o").touch()
        with self.assertRaises(ValueError):
            pack(self.src, *self.scope)

    def test_wrong_revisions_missing_files_and_unexpected_paths(self):
        bundle = pack(self.src, *self.scope)
        for n, key in enumerate(["backend", "compiler", "platform"]):
            with self.assertRaises(ValueError):
                unpack(dict(bundle, **{key: "other"}), self.root / str(n), *self.scope)
        files = bundle["cases"]["guest0"]["files"]
        for n, bad in enumerate([dict(files, **{"../../foreign": ""}), {}, dict(files, run="!")]):
            with patch.dict(files, bad, clear=True), self.assertRaises(ValueError):
                unpack(bundle, self.root / f"dest{n}", *self.scope)
        self.assertFalse((self.root / "foreign").exists())
        bundle["cases"]["guest0"]["emission"] = ["guest.o"]
        with self.assertRaises(ValueError):
            unpack(bundle, self.root / "tainted", *self.scope)

    def test_verifier_checks_source_bytes_independently(self):
        bundle = pack(self.src, *self.scope)
        self.cases[0][1].write_text("changed")
        with self.assertRaisesRegex(ValueError, "source changed"):
            unpack(bundle, self.root / "different", *self.scope)
