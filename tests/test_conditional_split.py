import runpy
import tempfile
import unittest
from pathlib import Path

reports = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'bin/conditional-split.py'))['reports']


class ReportTests(unittest.TestCase):
    def test_wrong_lane_empty_duplicate_skipped_and_failed(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            file = folder / 'TEST-dev.oreslang.Sample.xml'
            xml = ('<testsuite name="dev.oreslang.Sample" tests="2" failures="0" errors="0" skipped="0">'
                   '<testcase classname="dev.oreslang.Sample" name="a"/>'
                   '<testcase classname="dev.oreslang.Sample" name="b"/></testsuite>')
            file.write_text(xml)
            reports(folder, {'Sample': 2})
            for old, new in [('Sample', 'Wrong'), ('tests="2"', 'tests="0"'),
                             ('name="b"', 'name="a"'), ('skipped="0"', 'skipped="1"'),
                             ('errors="0"', 'errors="1"'), ('failures="0"', 'failures="1"'),
                             ('name="a"/>', 'name="a"><skipped/></testcase>')]:
                file.write_text(xml.replace(old, new))
                with self.assertRaises(ValueError):
                    reports(folder, {'Sample': 2})


if __name__ == '__main__':
    unittest.main()
