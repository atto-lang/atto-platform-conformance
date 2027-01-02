import contextlib
import io
from pathlib import Path
import tempfile
import unittest
import compare as c


class TestTraces(unittest.TestCase):
    def test_matrix(self):
        expected = c.oracle()
        with tempfile.TemporaryDirectory() as tmp, contextlib.redirect_stdout(io.StringIO()):
            root = Path(tmp)
            trace = root / 'c.trace'
            trace.write_bytes(expected)
            self.assertEqual(c.check(root, ('c',), expected), 0)
            self.assertEqual(c.check(root, c.COMPILERS, expected), 1)
            other = root / 'rs-host.trace'
            other.write_bytes(expected)
            self.assertEqual(c.check(root, ('rs',), expected), 1)
            for bad in (expected[:-1], expected+b'x', b''):
                other.write_bytes(bad)
                self.assertEqual(c.check(root, ('c',), expected), 1)
            other.unlink()
            other.symlink_to(trace)
            self.assertEqual(c.check(root, ('c',), expected), 1)
            other.unlink()
            for pos, phase in ((0, 'forward'), (8*c.COUNT, 'recovery')):
                damaged = expected.copy()
                damaged[pos] ^= 1
                trace.write_bytes(damaged)
                self.assertEqual(c.compare(trace, expected), f'mismatch {phase} step 1')
            trace.rename(root / 'typo.trace')
            with self.assertRaises(ValueError):
                c.check(root, ('c',), expected)


if __name__ == '__main__':
    unittest.main()
