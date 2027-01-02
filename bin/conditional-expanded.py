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


def java(root, tmp, cases):
    # The compiler runs on a separate classpath. The emitted jar can use only java.base.
    deps = tmp / "deps"
    run("mvn", "-B", "-ntp", "-Dmaven.test.skip=true", "compile", "dependency:build-classpath",
        "-Dmdep.outputFile=" + str(deps), cwd=root, timeout=300)
    cp = str(root / "target/classes") + ":" + deps.read_text().strip()
    emitter = tmp / "Emit.java"
    emitter.write_text("""
import dev.oreslang.compiler.PureConditionalCompiler;
import java.nio.file.*;
class Emit {
    public static void main(String[] args) throws Exception {
        int id = 0;
        for (String source : Files.readAllLines(Path.of("cases"))) {
            String pkg = "g" + id++;
            var out = PureConditionalCompiler.compile(source);
            Files.writeString(Files.createDirectory(Path.of(pkg)).resolve("AttoGuest.java"),
                              "package " + pkg + "; " + out.javaSource());
        }
    }
}
""")
    (tmp / "cases").write_text("\n".join(c["source"] for c in cases))
    run("java", "-cp", cp, emitter, cwd=tmp)
    calls = [f"for(long x=-16;x<16;x++) System.out.println(g{i}.AttoGuest.run(x));"
             for i in range(len(cases))]
    runner = tmp / "Runner.java"
    runner.write_text("public class Runner { public static void main(String[] a) {"
                      + "\n".join(calls) + "}}")
    classes = tmp / "classes"
    classes.mkdir()
    run("javac", "-proc:none", "--limit-modules", "java.base", "-cp", classes,
        "-sourcepath", classes, "-d", classes, runner, *tmp.glob("g*/AttoGuest.java"))
    jar = tmp / "guests.jar"
    run("jar", "--create", "--file", jar, "--main-class", "Runner", "-C", classes, ".")
    result = run("java", "--limit-modules", "java.base", "-jar", jar)
    verify(result.splitlines(), [str(x) for c in cases for x in c["expected"]], "java.base jar")


def graal(root, tmp, cases):
    # The Truffle runner uses a fresh guest context per input. Its stdout is data only.
    deps = tmp / "deps"
    run("mvn", "-B", "-ntp", "-Dmaven.test.skip=true", "compile", "dependency:build-classpath",
        "-Dmdep.outputFile=" + str(deps), cwd=root, timeout=300)
    cp = str(root / "target/classes") + ":" + deps.read_text().strip()
    driver = tmp / "Expanded.java"
    driver.write_text("""
package dev.oreslang;
import java.nio.file.*;
import dev.oreslang.compiler.OresCompiler;
import org.graalvm.polyglot.*;
public class Expanded {
    public static void main(String[] args) throws Exception {
        int id = 0;
        for (String src : Files.readAllLines(Path.of(args[0]))) {
            String name = "expanded-" + id++ + ".atto";
            var checked = OresCompiler.parseAndTypeCheckStrictAtto(src);
            try (var lease = OresLanguage.openPrecheckedProgram(name, src, checked);
                 var ctx = Context.newBuilder(OresLanguage.ID).allowAllAccess(false).build()) {
                System.out.println(ctx.eval(Source.newBuilder(OresLanguage.ID, src, name).build()).asLong());
            }
        }
    }
}
""")
    sources = tmp / "cases"
    sources.write_text("\n".join(c["source"].replace("pub fnc main(", "fnc probe(")
                                 + f" pub fnc main():int{{return probe({x});}}"
                                 for c in cases for x in INPUTS))
    run("javac", "-proc:none", "-cp", cp, "-d", tmp, driver)
    result = run("java", "-Dpolyglot.engine.WarnInterpreterOnly=false", "-cp", str(tmp) + ":" + cp,
                 "dev.oreslang.Expanded", sources, cwd=root, timeout=300)
    verify(result.splitlines(), [str(x) for c in cases for x in c["expected"]], "Truffle")


def image(root, tmp, cases):
    # Native Image hosts the interpreter. Test the packaged runtime with no JVM launcher.
    exe = root / "target/ores-aot"
    with exe.open("rb") as stream:
        verify(stream.read(4), b"\x7fELF", "native interpreter")
    for i, c in enumerate(cases):
        src = c["source"].replace("pub fnc main(", "fnc probe(")
        checks = [f"if probe({x}) eq {want} do else return {j + 1}; fi"
                  for j, (x, want) in enumerate(zip(INPUTS, c["expected"], strict=True))]
        guest = tmp / f"case{i}.atto"
        guest.write_text(src + " pub fnc main():int{" + " ".join(checks) + " return 42; }")
        code = subprocess.run([exe, "--mode=aot", "--platform=linux", guest],
                              cwd=root, timeout=30).returncode
        verify(code, 42, f"native interpreter guest {i}")


def net(root, tmp, cases, native=False):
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
    if not native:
        run("dotnet", "run", "-c", "Release", cwd=tmp, timeout=150)
        return
    # Require a linked executable that works in isolation, without any managed sidecars.
    subprocess.run(["dotnet", "publish", "run.csproj", "-c", "Release", "-r", "linux-x64",
                    "-p:PublishAot=true", "-o", tmp / "out"], cwd=tmp, check=True, timeout=360)
    isolated = tmp / "isolated"
    isolated.mkdir()
    exe = isolated / "guest"
    (tmp / "out/run").rename(exe)
    with exe.open("rb") as stream:
        verify(stream.read(4), b"\x7fELF", "Native AOT")
    run(exe, cwd=isolated)


if __name__ == "__main__":
    runners = {"java": java, "graal": graal, "graal-image": image, "net-aot": net, "net": net, "llvm": llvm, "forge": forge, "cranelift": cranelift,
               "js": node, "rs": node}
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backend", choices=runners)
    parser.add_argument("workspace", type=Path)
    args = parser.parse_args()
    backend = args.backend
    workspace = args.workspace.resolve()
    root = workspace / ("atto-source." + backend.split("-")[0])
    spec = workspace / "atto-spec/conformance/pure-conditionals-scalar-v1.json"
    if backend in {"java", "graal", "graal-image"}:
        import runpy
        compare = runpy.run_path(str(Path(__file__).with_name("conditional-split.py")))["compare"]
        j = workspace / "atto-source.java"
        g = workspace / "atto-source.graal"
        compare(json.loads(spec.read_text()), runpy.run_path(str(j / "scripts/pure-conditional-aot.py")),
                (g / "tests/fixtures/conditional-scalar-v1.tsv").read_text(),
                (j / "src/test/java/dev/oreslang/PureConditionalAotProbe.java").read_text())
    else:
        verify((root / "tests/fixtures" / spec.name).read_bytes(), spec.read_bytes(), "fixture drift")
    cases = list(generate())
    verify(len({c["source"] for c in cases}), 32, "unique guests")
    verify(len(set(INPUTS)), 32, "unique inputs")
    for case in cases:
        verify(len(case["expected"]), 32, "oracle length")
    with tempfile.TemporaryDirectory() as folder:
        extra = [backend] if runners[backend] is node else []
        if backend == "net-aot":
            extra = [True]
        runners[backend](root, Path(folder), cases, *extra)
    print(f"backend={backend} expanded=1024")
