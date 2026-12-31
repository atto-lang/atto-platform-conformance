"""Synthetic host checks. No compiler execution or certification."""
import copy
import unittest

from gate import (IDENTITIES, EXECUTABLE_IDENTITIES, MODE_CENSUS, REFERENCE,
                  cases, check, required_repositories, qualification_source)


class TestCoverage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.live = ["atto-source.future", "atto-spec"]
        baseline = cases()
        cls.rows = []
        for repo in sorted(required_repositories(cls.live)):
            for case, (digest, verdict) in baseline.items():
                ok = verdict == "RETURNS_42"
                identities = {name: dict(revision="a" * 40, tree="b" * 40)
                              for name in IDENTITIES}
                for name in EXECUTABLE_IDENTITIES:
                    identities[name]["sha256"] = "c" * 64
                entrypoints = {}
                for mode in MODE_CENSUS:
                    emits = ok and mode != "check"
                    guest = dict(path="guest.bin", kind="file", bytes=12, sha256="d" * 64)
                    entrypoints[mode] = dict(
                        status="executed", kind="check" if mode == "check" else "build-run",
                        receipt_sha256="e" * 64, source_sha256=digest,
                        local=verdict, compiler_binary_sha256="c" * 64,
                        destination_empty_before=True, compiler_exit=0 if ok else 1,
                        guest_exit=42 if emits else None, artifacts=[guest] if emits else [],
                        executed_artifact=dict(path="guest.bin", sha256="d" * 64) if emits else None)
                cls.rows.append(dict(
                    repository=repo, case=case, compiler_check="in-pass",
                    compiler_reference_access=False, reference=REFERENCE,
                    reference_stage="standalone", compiler_input=digest, reference_input=digest,
                    cross_check="AGREE", coverage="complete", local=verdict, canonical=verdict,
                    compiler_exit=0 if ok else 1, artifact_bytes=12 if ok else 0,
                    guest_exit=42 if ok else None, identities=identities, entrypoints=entrypoints,
                    boundary=dict(compiler_environment="1" * 64, reference_environment="2" * 64,
                                  build_dependencies_sha256="3" * 64, linked_objects_sha256="4" * 64,
                                  subprocesses_sha256="5" * 64, entrypoint_inventory_sha256="6" * 64),
                    comparison=dict(inventory_sha256="7" * 64, compiler_report_sha256="8" * 64,
                                    reference_receipt_sha256="9" * 64, inventory_checked=True,
                                    require_mir=True, require_agreement=True,
                                    functions_expected=1, functions_agreed=1)))

    def changed_row(self, index, update):
        row = copy.deepcopy(self.rows[index])
        update(row)
        return [*self.rows[:index], row, *self.rows[index + 1:]]

    def test_preexisting_minimum_row_cannot_certify_ordinary_paths(self):
        def strip(row):
            for field in ("identities", "entrypoints", "boundary", "comparison"):
                row.pop(field)
        with self.assertRaises(ValueError):
            check(self.live, self.changed_row(0, strip))

    def test_path_evidence_must_execute_every_present_path(self):
        changes = [
            lambda row: row["entrypoints"].pop("cached"),
            lambda row: row["entrypoints"]["check"].update(compiler_exit=1),
            lambda row: row["entrypoints"]["ordinary"].update(status="check-only"),
            lambda row: row["entrypoints"]["ordinary"].update(kind="check"),
            lambda row: row["entrypoints"]["optimized"].update(status="NOT_EXECUTED"),
            lambda row: row["entrypoints"]["cached"].update(compiler_exit=1),
            lambda row: row["entrypoints"]["incremental"].update(source_sha256="0" * 64),
            lambda row: row["entrypoints"]["linked-package"].update(destination_empty_before=False),
            lambda row: row["entrypoints"].update(check=dict(status="not-present", receipt_sha256="a" * 64)),
            lambda row: row["entrypoints"]["ordinary"].update(executed_artifact=None),
            lambda row: row["entrypoints"]["ordinary"]["executed_artifact"].update(sha256="0" * 64),
            lambda row: row["entrypoints"]["ordinary"].update(guest_exit=42.0),
        ]
        for update in changes:
            with self.subTest(update=update), self.assertRaises(ValueError):
                check(self.live, self.changed_row(0, update))

    def test_negative_artifact_inventory_must_be_empty_even_for_zero_bytes(self):
        for artifact in [dict(path="empty.o", kind="file", bytes=0, sha256="0" * 64),
                         dict(path="generated", kind="directory", bytes=0, sha256=None)]:
            with self.assertRaises(ValueError):
                check(self.live, self.changed_row(1, lambda row:
                    row["entrypoints"]["ordinary"]["artifacts"].append(artifact)))

    def test_optional_absence_requires_audited_consistent_inventory(self):
        absent = dict(status="not-present", receipt_sha256="a" * 64)
        # A compiler may have no separate optimized mode. The absence applies to all cases.
        rows = copy.deepcopy(self.rows)
        for row in rows:
            if row["repository"] == rows[0]["repository"]:
                row["entrypoints"]["optimized"] = absent
        check(self.live, rows)
        with self.assertRaises(ValueError):
            check(self.live, self.changed_row(0, lambda row:
                  row["entrypoints"].update(optimized=absent)))

    def test_separation_and_independent_inventory_must_be_evidenced(self):
        changes = [
            lambda row: row["boundary"].update(reference_environment=row["boundary"]["compiler_environment"]),
            lambda row: row["boundary"].pop("linked_objects_sha256"),
            lambda row: row["boundary"].update(subprocesses_sha256=""),
            lambda row: row["comparison"].update(inventory_checked=False),
            lambda row: row["comparison"].update(require_mir=False),
            lambda row: row["comparison"].update(require_agreement=False),
            lambda row: row["comparison"].update(functions_expected=0, functions_agreed=0),
            lambda row: row["comparison"].update(functions_expected=2),
            lambda row: row["identities"]["compiler"].update(revision="0" * 40),
            lambda row: row["identities"]["reference"].update(revision="0" * 40),
        ]
        for update in changes:
            with self.subTest(update=update), self.assertRaises(ValueError):
                check(self.live, self.changed_row(0, update))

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
