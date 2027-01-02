"""Test committed scalar state and queued replies using native integer mail.

This guest enqueues the entire trace up front. Only a harness with a live
address can also test a new send after READY and inspect generation identity.
"""

from pathlib import Path
import json
import subprocess
import sys
from tempfile import TemporaryDirectory

here = Path(__file__).resolve().parent
backend = sys.argv[1]
trace = json.loads((here.parent / "restart.json").read_text())
source = (here / "recovery.atto").read_text()
if backend == "c":
    # The exact frontend pinned by C predates state blocks.
    source = source.replace("state { let int total; }", "let int total;")
    compiler = "target/debug/attoc-c"
    flags = ["-std=c11", "-Iruntime", "-DATTO_PORTABLE_CHECKED"]
    runtime = "runtime/atto_rt.c"
elif backend == "llvm":
    compiler = "target/debug/atto-llvm"
    flags = ["-pthread", "-DATTO_ACTOR_RESTART_LIMIT=1"]
    runtime = "runtime/actor_runtime.c"
else:
    raise ValueError(backend)

with TemporaryDirectory() as tmp:
    path = Path(tmp) / "counter.atto"
    path.write_text(source)
    code = path.with_suffix(".c" if backend == "c" else ".ll")
    binary = path.with_suffix(".bin")
    cmd = [compiler, path, "-o", code]
    if backend == "llvm":
        cmd.append("--emit-llvm")
    subprocess.run(cmd, check=True, timeout=60)
    subprocess.run(
        ["clang", "-O2", *flags, code, runtime, "-o", binary], check=True, timeout=90
    )
    result = subprocess.run(
        [binary], capture_output=True, text=True, timeout=30, check=True
    )
    expected = "".join(f"{n}\n" for n in trace["expected"]["replies"])
    if result.stdout != expected:
        raise ValueError((backend, expected, result.stdout, result.stderr))
    if backend == "c" and result.stderr.splitlines() != [
        "ACTOR:0 PANIC:1 RESTARTED",
        "RESULT:0",
    ]:
        raise ValueError(("unexpected C restart report", result.stderr))
    print(backend, "committed state and queued replies", result.stdout.splitlines())
