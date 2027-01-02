import unittest
from matrix import binding_cases, cases, constructor_cases, method_cases


class MatrixTest(unittest.TestCase):
    def test_additional_profiles(self):
        for generate, total, controls in [(binding_cases, 8, 6), (constructor_cases, 6, 4),
                                          (method_cases, 3, 3)]:
            suite = list(generate())
            self.assertEqual(total, len(suite))
            self.assertEqual(total, len({case['id'] for case in suite}))
            self.assertEqual(controls, sum('control' in case for case in suite))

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
