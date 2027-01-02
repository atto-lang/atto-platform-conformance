"""Run the same Atto guests on an experimental compiler or an external adapter."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent


def cases(directory, count):
    rows = json.loads((directory / "cases.json").read_text())
    names = set()
    errors = {"E_SELECT_CANCELLED", "E_LIVE_WRITE_WOULD_BLOCK"}
    for row in rows:
        name = row["name"]
        if not re.fullmatch("[a-z0-9-]+", name) or name in names:
            raise ValueError(name)
        names.add(name)
        if set(row) == {"name", "value"} and type(row["value"]) is int:
            continue
        if set(row) != {"name", "error"} or row["error"] not in errors:
            raise ValueError(row)
    if len(rows) != count or names != {p.stem for p in directory.glob("*.atto")}:
        raise ValueError(f"incomplete {directory.name} corpus")
    return rows


def build(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, timeout=300).stdout


def native(js, llvm, tmp):
    cxx = os.getenv("CXX", "g++")
    include = llvm / "src/main/cpp"
    scheduler, runtime = tmp / "scheduler.o", tmp / "runtime.o"
    build(os.getenv("CC", "gcc"), "-std=c11", "-O1", "-pthread", "-I", include,
          "-c", include / "oreslang/runtime/NativeActorScheduler.c", "-o", scheduler)
    build(cxx, "-std=c++20", "-O1", "-I", include,
          "-c", llvm / "tools/select-v1/runtime.cpp", "-o", runtime)

    def compile_guest(src):
        stem = tmp / src.stem
        ir, obj = stem.with_suffix(".ll"), stem.with_suffix(".o")
        ir.write_bytes(build("node", llvm / "tools/select-v1/emit.mjs", js, src))
        build(os.getenv("LLC", "llc"), "-filetype=obj", "-relocation-model=pic", ir, "-o", obj)
        build(cxx, obj, runtime, scheduler, "-pthread", "-o", stem)
        return [stem]

    return compile_guest


def verify(row, result):
    expected = ((1, b"", (row["error"] + "\n").encode()) if "error" in row
                else (0, (str(row["value"]) + "\n").encode(), b""))
    actual = (result.returncode, result.stdout, result.stderr)
    if actual != expected:
        raise RuntimeError(f"{row['name']} expected {expected!r}, got {actual!r}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--js", type=Path, help="JS compiler checkout, also needed by LLVM")
    parser.add_argument("--llvm", type=Path, help="LLVM checkout for native execution")
    parser.add_argument("--adapter", type=Path, help="external compile-and-run executable")
    parser.add_argument("--suite", choices=("rendezvous-v1", "edits-v1"), default="rendezvous-v1")
    args = parser.parse_args()
    if bool(args.js) == bool(args.adapter) or (args.llvm and not args.js):
        parser.error("use --js ROOT [--llvm ROOT] or --adapter EXE")
    directory = ROOT.parent / args.suite
    rows = cases(directory, 24 if args.suite == "rendezvous-v1" else 10)
    with tempfile.TemporaryDirectory(dir=args.js if not args.llvm else None) as build_dir:
        tmp = Path(build_dir).resolve()
        if args.llvm:
            command = native(args.js.resolve(), args.llvm.resolve(), tmp)
        elif args.js:
            def command(src):
                return ["node", ROOT / "js.mjs", args.js.resolve(), src, tmp / (src.stem + ".mjs")]
        else:
            def command(src):
                return [args.adapter.resolve(), src]
        for row in rows:
            cmd = command(directory / (row["name"] + ".atto"))
            verify(row, subprocess.run(cmd, capture_output=True, timeout=90))
            print("PASS", row["name"], flush=True)
    print(f"PASS {len(rows)} {args.suite} guests")


if __name__ == "__main__":
    main()
