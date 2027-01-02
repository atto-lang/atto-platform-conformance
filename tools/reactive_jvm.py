"""Verify the ordinary direct compiler or Truffle CLI from an exact checkout.

Run from the compiler root after Maven compile and dependency:build-classpath.
Each case uses fresh guest state. Never count compiler rejection as execution.
"""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile

from reactive_signals import SPEC, cases

HERE = Path(__file__).resolve().parent
LIB = HERE.parent / "fixtures" / "reactive-layers"
MODES = ("direct", "truffle", "truffle-native", "truffle-hybrid")


def run(command, timeout=40):
    return subprocess.run(command, capture_output=True, text=True, timeout=timeout)


def require(condition, context):
    if not condition:
        raise RuntimeError(context)


def compile_all(work, cp, paths):
    subprocess.run(["javac", "-proc:none", "-cp", cp, "-d", work, HERE / "CompileSignals.java"], check=True)
    subprocess.run(["java", "--enable-native-access=ALL-UNNAMED", "-cp", str(work) + ":" + cp,
                    "CompileSignals", *paths], check=True, timeout=300)
    runtime = Path("target/classes/dev/oreslang/runtime")
    shutil.copytree(runtime, work / "support/dev/oreslang/runtime")


def execute_direct(work, path, expected):
    classes = Path(str(path) + ".classes")
    main = Path(str(path) + ".main")
    diagnostic = Path(str(path) + ".diagnostic")
    if diagnostic.exists():
        require(not main.exists() and not classes.exists(), path)
        return 3, diagnostic.read_text()
    require(expected != "reject", f"unexpected admission of {path}")
    binary = main.read_text()
    jar = work / "signal.jar"
    with ZipFile(jar, "w") as archive:
        archive.writestr("META-INF/MANIFEST.MF", f"Manifest-Version: 1.0\nMain-Class: {binary}\n\n")
        for root in (classes, work / "support"):
            for entry in root.rglob("*.class"):
                archive.write(entry, entry.relative_to(root))
    # The same standalone JAR runs with and without JVM compilation.
    first = run(["java", "-Xint", "-Xverify:all", "-jar", jar])
    second = run(["java", "-Xverify:all", "-jar", jar])
    require(first.returncode == second.returncode and first.stdout == second.stdout, (first, second))
    if expected == "overflow":
        require("ORES_I64_OVERFLOW" in second.stderr, second)
    require(not first.stdout, first)
    return first.returncode, first.stderr


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("mode", choices=MODES)
    cli.add_argument("spec", type=Path)
    cli.add_argument("--native-image", action="store_true", help="also check direct diamond image")
    args = cli.parse_args()
    require(not args.native_image or args.mode == "direct", "image requires direct mode")
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    require(subprocess.run(["git", "diff", "--quiet", "HEAD"]).returncode == 0, "dirty build sources")
    suite = list(cases(args.spec))
    require(len(suite) == 152, "incomplete corpus")
    for layer in ("core", "alloc", "std"):
        suite.append(("library/" + layer, (LIB / (layer + ".atto")).read_text(), 42))
    cp = "target/classes:" + Path("target/shared-stdlib-classpath").read_text().strip() if args.mode in ("direct", "truffle") else None
    if args.mode == "truffle":
        launcher = ["java", "--enable-native-access=ALL-UNNAMED", "-Dtruffle.UseFallbackRuntime=true",
                    "-Dpolyglot.engine.WarnInterpreterOnly=false", "-cp", cp,
                    "dev.oreslang.launcher.OresMain", "--mode=aot"]
    elif args.mode != "direct":
        image = "aot" if args.mode == "truffle-native" else "hybrid"
        launcher = ["target/ores-" + image, "--mode=" + image, "--platform=linux"]
    with TemporaryDirectory(dir="target") as directory:
        work = Path(directory).resolve()
        paths = [work / f"guest{i}.atto" for i in range(len(suite))]
        for path, (_, source, _) in zip(paths, suite, strict=True):
            path.write_text(source, encoding="utf-8")
        if args.mode == "direct":
            compile_all(work, cp, paths)
        failures = []
        for path, (name, source, expected) in zip(paths, suite, strict=True):
            if args.mode == "direct":
                status, diagnostic = execute_direct(work, path, expected)
            else:
                guest = run([*launcher, path])
                require(not guest.stdout, guest)
                status, diagnostic = guest.returncode, guest.stderr
            if expected == "reject":
                marker = "malformed integer separator" if name == "main/separator" else "E_REACTIVE_INT"
                ok = status == (3 if args.mode == "direct" else 1) and marker in diagnostic
            elif expected == "overflow":
                ok = status == 1 and "ORES_I64_OVERFLOW" in diagnostic
            else:
                # This closed corpus uses portable process exit codes only.
                require(type(expected) is int and 0 <= expected < 126, name)
                ok = status == expected
            if not ok:
                failures.append(name)
                print("FAIL", name, expected, status, diagnostic[-900:], flush=True)
                continue
            print(json.dumps(dict(case=name, mode=args.mode, revision=head, spec=SPEC,
                                  source=hashlib.sha256(source.encode()).hexdigest(),
                                  outcome=expected, status=status)), flush=True)
            if name == "diamond/base" and args.native_image:
                executable = work / "diamond"
                subprocess.run(["native-image", "--no-fallback", "-Ob", "-jar", work / "signal.jar",
                                "-o", executable], check=True, timeout=480)
                native = run([executable])
                require(native.returncode == 42, native)
                print("direct Native Image diamond returned 42", flush=True)
        require(not failures, failures)
        print(args.mode, "150 corpus cases, 2 overflows and 3 linked library guests passed")


if __name__ == "__main__":
    main()
