import unittest
from matrix import cases


class MatrixTest(unittest.TestCase):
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
