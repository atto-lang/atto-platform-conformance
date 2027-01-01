import copy
import importlib.util
import json
from pathlib import Path
import unittest

root = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("replay", root/"formal/replay_exceptional_ssa_backends.py")
replay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(replay)
base = json.loads((root/"formal/exceptional-ssa/backends.json").read_text())
class RegistryTests(unittest.TestCase):
    def test_exact_inventory(self):
        replay.validate(base)
    def test_denials(self):
        changes = [
            lambda m: m["backends"].pop(),
            lambda m: m["backends"].append(m["backends"][0]),
            lambda m: m["backends"][0].update(repo="evil/atto-source.rs"),
            lambda m: m["backends"][0].update(ref="main"),
            lambda m: m["backends"][0].update(tree="0"*40),
            lambda m: m["backends"][1].update(repo=m["backends"][0]["repo"]),
            lambda m: m.update(proof_blob="0"*40),
            lambda m: m["solver_results"].__setitem__(0,"sat"),
            lambda m: m.update(scope="compiler certified"),
            lambda m: m.update(guest_pass=True),
        ]
        for change in changes:
            m = copy.deepcopy(base)
            change(m)
            with self.assertRaises(ValueError):
                replay.validate(m)
if __name__ == "__main__":
    unittest.main()
