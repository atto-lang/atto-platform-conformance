import unittest
from itertools import combinations
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from compare_native import compare
from matrix import (binding_cases, cases, constructor_cases, context_cases, default_cases,
                    diagnostic_cases, dispatch_cases, expanded_cases, expression_cases,
                    inference_cases, method_cases, shared_cases)


class MatrixTest(unittest.TestCase):
    def test_native_comparison_checks_both_forms_and_both_compilers(self):
        cases = [next(context_cases())]
        compilers = ['baseline', 'candidate']
        with TemporaryDirectory() as work:
            source = Path(work) / 'guest.atto'
            with patch('compare_native.compile_case', return_value=b'example'):
                report = compare(cases, compilers, source, True)
                self.assertEqual(1, report['identicalPairs'])
            for i in (1, 2, 3):
                outputs = [b'example'] * 4
                outputs[i] = b'changed'
                with self.subTest(i=i), patch('compare_native.compile_case', side_effect=outputs):
                    with self.assertRaises(RuntimeError):
                        compare(cases, compilers, source, True)

    def test_additional_profiles(self):
        for generate, total, controls in [
            (diagnostic_cases, 4, 0), (default_cases, 6, 6), (expression_cases, 12, 12),
            (binding_cases, 8, 6), (constructor_cases, 6, 4), (method_cases, 3, 3),
            (context_cases, 9, 9), (dispatch_cases, 8, 8),
            (lambda: dispatch_cases(inherited=True), 4, 4), (inference_cases, 3, 3),
        ]:
            suite = list(generate())
            self.assertEqual(total, len(suite))
            self.assertEqual(total, len({case['id'] for case in suite}))
            self.assertEqual(controls, sum('control' in case for case in suite))

    def test_shared_matrix(self):
        suite = list(shared_cases())
        self.assertEqual(1106, len(suite))
        self.assertEqual(len(suite), len({case['id'] for case in suite}))
        self.assertEqual(len(suite), len({case['source'] for case in suite}))
        self.assertEqual(869, sum('control' in case for case in suite))
        for case in suite:
            if 'control' in case:
                self.assertNotEqual(case['source'], case['control'])
                self.assertEqual('return-i64', case['expected']['kind'])
            else:
                self.assertFalse(case['expected']['artifact'])

    def test_four_slot_coverage(self):
        suite = list(expanded_cases())
        self.assertEqual(1058, len(suite))
        self.assertEqual(829, sum('control' in case for case in suite))
        self.assertEqual(len(suite), len({case['source'] for case in suite}))
        self.assertEqual(len(suite), len({case['id'] for case in suite}))
        by_order = {}
        for case in suite:
            if case['id'].startswith('four-') and 'control' in case:
                _, order, styles = case['id'].split('-')
                by_order.setdefault(order, []).append(styles)
        self.assertEqual(24, len(by_order))
        for samples in by_order.values():
            for indexes in combinations(range(4), 3):
                self.assertEqual(27, len({tuple(s[i] for i in indexes) for s in samples}))

    def test_unique_programs_and_controls(self):
        suite = list(cases())
        self.assertEqual(194, len(suite))
        for key in ('id', 'source'):
            self.assertEqual(len(suite), len({case[key] for case in suite}))
        self.assertEqual(181, sum('control' in case for case in suite))
        for case in suite:
            if 'control' in case:
                self.assertNotEqual(case['source'], case['control'])
                self.assertEqual('return-i64', case['expected']['kind'])
            else:
                self.assertFalse(case['expected']['artifact'])


if __name__ == '__main__':
    unittest.main()
