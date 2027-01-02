"""Run 32 generated Chapter 27 guests across 32 arguments apiece, after a fresh build."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

INPUTS = list(range(-16, 16))


def generate():
    for n in range(32):
        lo, hi, delta = n % 8 - 10, n // 8 + 2, n + 1
        # Overlap on purpose. The second predicate also matches every first-arm input.
        left = f"const int a = x + {delta}; a * 2;"
        middle = f"if x eq {hi} then {delta} else x - {delta} fi"
        right = f"const int a = x * 3; a + {delta}"
        expr = (f"if x < {lo} then {left} elif x < {hi + 1} then {middle} "
                f"elif false then x + 9223372036854775807 else {right} fi")
        source = "pub fnc main(int x): int { const int y = " + expr + "; return y; }"
        values = []
        for x in INPUTS:
            if x > hi:
                result = 3 * x + delta
            elif x == hi:
                result = delta
            elif x >= lo:
                result = x - delta
            else:
                result = 2 * (x + delta)
            values.append(result)
        yield dict(source=source, expected=values)


def run(*cmd, cwd=None, stdin=None, timeout=60):
    return subprocess.run(cmd, cwd=cwd, input=stdin, stdout=subprocess.PIPE,
                          text=True, timeout=timeout, check=True).stdout


def verify(got, expected, label):
    if got != expected:
        raise ValueError(f"{label}: expected {expected!r}, got {got!r}")


def node(root, tmp, cases, backend):
    driver = Path(__file__).with_name("conditional-expanded.mjs")
    output = run("node", driver, backend, root, tmp,
                 stdin=json.dumps(dict(inputs=INPUTS, cases=cases)), timeout=300)
    verify(json.loads(output), [c["expected"] for c in cases], backend)


def cranelift(root, tmp, cases):
    guest = tmp / "guest.atto"
    for case in cases:
        guest.write_text(case["source"])
        for x, want in zip(INPUTS, case["expected"], strict=True):
            got = run(root / "target/debug/orescranelift", "run", guest, str(x))
            verify(got, f"{want}\n", (case["source"], x))


def forge(root, tmp, cases):
    (tmp / "driver.c").write_text(r"""
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <inttypes.h>
struct outcome { int64_t value; uint64_t tag, effect; };
extern void oresforge_entry_effect(struct outcome *, int64_t);
int main(int argc, char **argv) {
    for (int i = 1; i < argc; ++i) {
        struct outcome out = {0, 99, 99};
        oresforge_entry_effect(&out, strtoll(argv[i], NULL, 10));
        if (out.tag || out.effect) return 1;
        printf("%" PRId64 "\n", out.value);
    }
    return 0;
}
""")
    for i, case in enumerate(cases):
        (tmp / "guest.atto").write_text(case["source"])
        asm = run(root / "build/oresforge", "emit-call-asm", "x86_64", "guest.atto", cwd=tmp)
        (tmp / "guest.s").write_text(asm)
        exe = tmp / f"guest{i}"
        run("cc", "-O2", "driver.c", "guest.s", "-o", exe, cwd=tmp)
        got = run(exe, *map(str, INPUTS))
        verify(got.splitlines(), list(map(str, case["expected"])), case["source"])


def llvm(root, tmp, cases):
    for i, case in enumerate(cases):
        guest = tmp / "guest.atto"
        body = case["source"].replace("pub fnc main(", "fnc probe(")
        checks = [f"if probe({x}) eq {want} do else return 1; fi"
                  for x, want in zip(INPUTS, case["expected"], strict=True)]
        guest.write_text(body + " pub fnc main(): int { " + " ".join(checks) + " return 0; }")
        ir = run(root / "build/oreslang-llvmc", guest)
        for opt in ("-O0", "-O2"):
            exe = tmp / f"guest{i}{opt}"
            run("clang-18", opt, "-Wno-override-module", "-x", "ir", "-", "-o", exe, stdin=ir)
            verify(run(exe), "", (i, opt))


def net(root, tmp, cases):
    dll = root / "compiler/Atto.Cil.Compiler/bin/Release/net8.0/Atto.Cil.Compiler.dll"
    functions, checks = [], []
    for i, case in enumerate(cases):
        functions.append(case["source"].replace("main(", f"probe{i}("))
        for x, want in zip(INPUTS, case["expected"], strict=True):
            checks.append(f'if (Functions.probe{i}({x}) != {want}) throw new System.Exception("{i}/{x}");')
    functions.append("pub fnc main():int{return 0;}")
    (tmp / "guest.atto").write_text("\n".join(functions))
    run("dotnet", dll, "--typed-scalar-v1", "guest.atto", "AttoGuest.dll", cwd=tmp)
    (tmp / "run.csproj").write_text("""<Project Sdk="Microsoft.NET.Sdk">
<PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net8.0</TargetFramework></PropertyGroup>
<ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath></Reference></ItemGroup>
</Project>""")
    (tmp / "Program.cs").write_text("using AttoGenerated;\n" + "\n".join(checks))
    run("dotnet", "run", "-c", "Release", cwd=tmp, timeout=150)


if __name__ == "__main__":
    runners = {"net": net, "llvm": llvm, "forge": forge, "cranelift": cranelift,
               "js": node, "rs": node}
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backend", choices=runners)
    parser.add_argument("workspace", type=Path)
    args = parser.parse_args()
    backend = args.backend
    workspace = args.workspace.resolve()
    root = workspace / ("atto-source." + backend)
    spec = workspace / "atto-spec/conformance/pure-conditionals-scalar-v1.json"
    verify((root / "tests/fixtures" / spec.name).read_bytes(), spec.read_bytes(), "fixture drift")
    cases = list(generate())
    verify(len({c["source"] for c in cases}), 32, "unique guests")
    verify(len(set(INPUTS)), 32, "unique inputs")
    for case in cases:
        verify(len(case["expected"]), 32, "oracle length")
    with tempfile.TemporaryDirectory() as folder:
        extra = [backend] if runners[backend] is node else []
        runners[backend](root, Path(folder), cases, *extra)
    print(f"backend={backend} expanded=1024")
