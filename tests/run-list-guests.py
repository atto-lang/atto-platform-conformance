"""Run the shared inventory through one actual compiler or Truffle launcher."""
import argparse
import json
import os
import re
import shutil
from hashlib import sha1
from zipfile import ZipFile
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1] / "fixtures" / "list-comprehension-v1"
CODES = dict(LC11="E_LIST_GUARD", LC12="E_LIST_ITERABLE", LC13="E_LIST_PROJECTION",
             LC14="E_LIST_COMPREHENSION_MIXED")


def execute(argv, cwd, env=None):
    return run(argv, cwd=cwd, env=env, capture_output=True, text=True, timeout=600)


def guest_command(mode, result):
    if mode == "java-jar":
        java = shutil.which("java")
        if not java:
            raise RuntimeError("a Java runtime is required")
        with ZipFile(result) as jar:
            if sorted(jar.namelist()) != ["Guest.class", "META-INF/MANIFEST.MF"]:
                raise RuntimeError("unexpected guest JAR contents")
            cls = jar.read("Guest.class")
            if not cls.startswith(bytes.fromhex("cafebabe")) or any(
                    name in cls for name in (b"dev/oreslang", b"truffle", b"org/graalvm")):
                raise RuntimeError("expected standalone guest bytecode")
        return [str(Path(java).resolve()), "-Xverify:all", "-jar", str(result)]
    with result.open("rb") as guest:
        if guest.read(4) != b"\x7fELF" or not os.access(result, os.X_OK):
            raise RuntimeError("expected a native Linux guest executable")
    return [str(result)]


def check(case, args, source):
    expected = case["expected"]
    direct = args.mode == "graal-truffle"
    with TemporaryDirectory() as tmp:
        work = Path(tmp)
        src = work / "input.atto"
        src.write_bytes(source)
        result = work / ("guest.jar" if args.mode == "java-jar" else "guest")
        argv = args.command + [str(src)]
        if not direct:
            argv.append(str(result))
        proc = execute(argv, work)
        src.unlink()
        if expected["kind"] == "compile_rejection":
            code = expected.get("diagnostic") or CODES[case["id"]]
            matched = re.search(r"\b" + re.escape(code) + r"\b", proc.stderr)
            if proc.returncode != 1 or not matched or os.path.lexists(result):
                raise RuntimeError(f"{case['id']} expected rejection {code}, got {proc.returncode} {proc.stderr}")
            return code
        if not direct:
            if proc.returncode or result.is_symlink() or not result.is_file():
                raise RuntimeError(f"{case['id']} build failed {proc.stderr}")
            cmd = guest_command(args.mode, result)
            with TemporaryDirectory() as empty:
                proc = execute(cmd, empty, env={})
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
        if case["id"] in passed or case["path"] != case["id"] + ".atto":
            raise RuntimeError("invalid or duplicate guest case")
        source = (ROOT / case["path"]).read_bytes()
        header = f"blob {len(source)}\0".encode()
        if sha1(header + source).hexdigest() != case["blob"]:
            raise RuntimeError(f"{case['id']} fixture differs from manifest")
        outcome = check(case, args, source)
        print(args.mode, case["id"], outcome, flush=True)
        passed.add(case["id"])
    # A compiler that always returns 42 would pass every positive row.
    # Reverse the independent oracle and use an exit distinct from CLI failure.
    if "LC30" not in passed:
        raise RuntimeError("missing dependent generator control")
    oracle = (ROOT / "LC30.atto").read_bytes()
    reversed_oracle = oracle.replace(b"[21, 31, 32]", b"[32, 31, 21]").replace(
        b"then 42 else 1 fi", b"then 42 else 17 fi")
    if b"[32, 31, 21]" not in reversed_oracle or b"else 17 fi" not in reversed_oracle:
        raise RuntimeError("unexpected LC30 oracle")
    control = {"id": "LC30-reversed", "expected": {"kind": "exit", "value": 17}}
    print(args.mode, control["id"], check(control, args, reversed_oracle), flush=True)
