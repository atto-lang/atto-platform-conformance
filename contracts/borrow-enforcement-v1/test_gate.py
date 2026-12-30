"""Synthetic host checks. No compiler execution or certification."""
import unittest

from gate import REFERENCE, cases, check, required_repositories, qualification_source


class TestCoverage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.live = ["atto-source.future", "atto-spec"]
        baseline = cases()
        cls.rows = []
        for repo in sorted(required_repositories(cls.live)):
            for case, (digest, verdict) in baseline.items():
                ok = verdict == "RETURNS_42"
                cls.rows.append(dict(
                    repository=repo, case=case, compiler_check="in-pass",
                    compiler_reference_access=False, reference=REFERENCE,
                    reference_stage="standalone", compiler_input=digest, reference_input=digest,
                    cross_check="AGREE", coverage="complete", local=verdict, canonical=verdict,
                    compiler_exit=0 if ok else 1, artifact_bytes=12 if ok else 0,
                    guest_exit=42 if ok else None))

    def test_historical_write_loan_receipts_cannot_qualify_current_sources(self):
        import hashlib
        for case, kind in [("BCV1-007", "pass"), ("BCV1-008", "fail")]:
            source = qualification_source({"id": case})
            data = source.read_bytes()
            self.assertIn(b"update(borrow! counter)", data)
            self.assertNotIn(b"update(mut counter)", data)
            archived = source.parents[3] / "fixtures/borrow-checker-v1" / kind / "write-loan.atto"
            digest = cases()[case][0]
            self.assertEqual(digest, hashlib.sha256(data).hexdigest())
            self.assertNotEqual(digest, hashlib.sha256(archived.read_bytes()).hexdigest())

    def test_includes_future_and_current(self):
        self.assertGreaterEqual(len(required_repositories(self.live)), 23)
        check(self.live, self.rows)
        with self.assertRaises(ValueError):
            check(self.live, [r for r in self.rows if r["repository"] != "atto-source.future"])

    def test_rejects_missing_duplicate_or_unlisted_evidence(self):
        for live, rows in [([], self.rows), (self.live, []), (self.live, self.rows[1:]),
                           (self.live, self.rows * 2), (["atto-source.java"], self.rows)]:
            with self.assertRaises(ValueError):
                check(live, rows)

    def test_rejects_delegation_skips_different_source_and_disagreement(self):
        for key, bad in dict(compiler_check="lint", compiler_reference_access=True,
                             reference_stage="embedded", reference="other",
                             local="E_MOVED", canonical="E_MOVED", compiler_input="wrong",
                             reference_input="wrong", cross_check="BACKEND_STRICTER",
                             coverage="NOT_EXECUTED", compiler_exit=False,
                             guest_exit=None, artifact_bytes=0).items():
            with self.subTest(key=key), self.assertRaises(ValueError):
                check(self.live, [dict(self.rows[0], **{key: bad}), *self.rows[1:]])

    def test_integer_guest_status(self):
        with self.assertRaises(ValueError):
            check(self.live, [dict(self.rows[0], guest_exit=42.0), *self.rows[1:]])

    def test_rejection_must_be_specific_and_emit_nothing(self):
        for change in [dict(compiler_exit=0), dict(artifact_bytes=1), dict(guest_exit=42),
                       dict(local="E_PARSE", canonical="E_PARSE")]:
            with self.assertRaises(ValueError):
                check(self.live, [self.rows[0], dict(self.rows[1], **change), *self.rows[2:]])
