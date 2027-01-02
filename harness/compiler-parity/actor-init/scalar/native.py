"""Compile each RS guest once and compare its output through both real test hosts."""

from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

source = Path(__file__).with_name("native.atto").read_text()
node, wasmtime = sys.argv[1:]


def check(program, expected):
    with TemporaryDirectory() as tmp:
        path = Path(tmp) / "worker.atto"
        path.write_text(program)
        wasm = path.with_suffix(".wasm")
        subprocess.run(["target/debug/attoc", path, "-o", wasm], check=True, timeout=60)
        for host, script in [("node", node), (sys.executable, wasmtime)]:
            actual = subprocess.check_output([host, script, wasm], timeout=30)
            if actual != expected:
                raise ValueError((script, expected, actual))


check(source, b"24442")
check(
    source.replace("data.seed - data.step", "(data.seed - data.step) * 2 + 1"), b"24485"
)
check(
    source.replace(
        "a.send(0);",
        "val b = spawn Worker() with { init { seed = 58; step = step; } }; a.send(0); b.send(0);",
    ),
    b"2444249",
)
print("RS and both hosts agree on computed and independent startup")
