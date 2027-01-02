"""Run the shared inventory through one actual compiler or Truffle launcher."""
import argparse
import json
import os
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1] / "fixtures" / "list-comprehension-v1"
CODES = dict(LC11="E_LIST_GUARD", LC12="E_LIST_ITERABLE", LC13="E_LIST_PROJECTION",
             LC14="E_LIST_COMPREHENSION_MIXED")


def execute(argv, cwd, env=None):
    return run(argv, cwd=cwd, env=env, capture_output=True, text=True, timeout=600)


def check(case, args):
    expected = case["expected"]
    src = ROOT / case["path"]
    direct = args.mode == "graal-truffle"
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        result = work / ("guest.jar" if args.mode == "java-jar" else "guest")
        argv = args.command + [str(src)]
        if not direct:
            argv.append(str(result))
        proc = execute(argv, work)
        if expected["kind"] == "compile_rejection":
            code = expected.get("diagnostic") or CODES[case["id"]]
            if proc.returncode <= 0 or code not in proc.stderr or os.path.lexists(result):
                raise RuntimeError(f"{case['id']} expected rejection {code}, got {proc.returncode} {proc.stderr}")
            return code
        if not direct:
            if proc.returncode or result.is_symlink() or not result.is_file():
                raise RuntimeError(f"{case['id']} build failed {proc.stderr}")
            cmd = [str(result)]
            if args.mode == "java-jar":
                cmd = ["java", "-Xverify:all", "-jar", str(result)]
            proc = execute(cmd, work, env={})
        if proc.returncode != expected["value"]:
            raise RuntimeError(f"{case['id']} expected {expected['value']}, got {proc.returncode} {proc.stderr}")
        return proc.returncode


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("java-jar", "java-native", "llvm-native", "graal-truffle"))
    parser.add_argument("command", nargs="+", help="launcher and flags before the input and output paths")
    args = parser.parse_args()
    cases = json.loads((ROOT / "manifest.json").read_text())["cases"]
    passed = set()
    for case in sorted(cases, key=lambda c: c["expected"]["kind"] != "exit"):
        control = case["expected"].get("positive_control")
        if control and control not in passed:
            raise RuntimeError(f"{case['id']} missing control {control}")
        outcome = check(case, args)
        print(args.mode, case["id"], outcome, flush=True)
        passed.add(case["id"])
