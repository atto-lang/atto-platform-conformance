import unittest
from itertools import combinations
from matrix import (binding_cases, cases, constructor_cases, default_cases, diagnostic_cases, expanded_cases,
                    expression_cases, method_cases)


class MatrixTest(unittest.TestCase):
    def test_additional_profiles(self):
        for generate, total, controls in [(diagnostic_cases, 4, 0), (default_cases, 6, 6), (expression_cases, 12, 12), (binding_cases, 8, 6), (constructor_cases, 6, 4),
                                          (method_cases, 3, 3)]:
            suite = list(generate())
            self.assertEqual(total, len(suite))
            self.assertEqual(total, len({case['id'] for case in suite}))
            self.assertEqual(controls, sum('control' in case for case in suite))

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
