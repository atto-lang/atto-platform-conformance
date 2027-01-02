"""Run the backend entry points directly, including both hosts for the RS binary."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
manifest = json.loads((HERE / "revisions.json").read_text())
REVISIONS = manifest["checkouts"]
cli = argparse.ArgumentParser()
cli.add_argument("--root", type=Path, help="short directory names under this directory")
cli.add_argument(
    "--fetch",
    action="store_true",
    help="fetch public pinned commits into a new directory",
)
cli.add_argument(
    "--targets", nargs="+", choices=sorted(REVISIONS), default=list(REVISIONS)
)
cli.add_argument(
    "--compatibility",
    action="store_true",
    help="exercise the older closed-program emitters separately",
)
cli.add_argument("--report", type=Path, help="write experimental results as JSON")
opt = cli.parse_args()
if opt.compatibility:
    if opt.targets != list(REVISIONS):
        cli.error("select individual experimental targets via verify.py")
    REVISIONS.update(manifest["compatibility"])
    opt.targets = [d for d in REVISIONS if d not in ("java", "spec")]
elif opt.report:
    cli.error("--report requires --compatibility")
if opt.fetch:
    if opt.root is None:
        cli.error("--fetch requires a new --root directory")
    opt.root.mkdir()
os.environ["CARGO_PROFILE_DEV_DEBUG"] = "0"


def name(d):
    if d == "spec":
        return "atto-spec"
    return "atto-runtime.wasm" if d == "wasm" else "atto-source." + d


def root(d):
    return (opt.root / d).resolve() if opt.root else HERE.parents[3] / name(d)


def run(d, *args):
    subprocess.run(args, cwd=root(d), check=True, timeout=1200)


def git(d, *args):
    return subprocess.check_output(
        ["git", *args], cwd=root(d), text=True, timeout=300
    ).strip()


required = set(opt.targets)
if "rs" in required:
    required.update(["wasm", "wasmtime"])
for d in sorted(required):
    pin = REVISIONS[d]
    if opt.fetch:
        root(d).mkdir()
        git(d, "init", "-q")
        git(
            d,
            "fetch",
            "-q",
            "--depth=1",
            "--no-tags",
            "https://github.com/atto-lang/" + name(d) + ".git",
            pin["commit"],
        )
        git(d, "checkout", "-q", "--detach", "FETCH_HEAD")
    commit, tree = git(d, "rev-parse", "HEAD", "HEAD^{tree}").splitlines()
    print("SOURCE_HEAD_TREE", d, commit, tree, flush=True)
    if commit != pin["commit"] or tree != pin["tree"]:
        if opt.fetch:
            raise ValueError("unexpected revision " + d)
        print("UNPINNED local checkout", d, flush=True)

subprocess.run(["node", HERE / "check.mjs"], check=True, timeout=30)
if opt.compatibility:
    # Older drivers can recreate a new child with the same inputs. Never
    # count that as recovery of an existing actor from committed state.
    run("rs", "cargo", "build", "--locked", "--bin", "attoc")
    run(
        "rs",
        sys.executable,
        "compiler/actor-init/native.py",
        "rs",
        root("wasm") / "tests/actor-init/run.mjs",
        root("wasmtime") / "tests/actor-init/run.py",
    )
    args = ["--root", opt.root.resolve()] if opt.root else []
    if opt.report:
        args += ["--report", opt.report.resolve()]
    subprocess.run([sys.executable, HERE / "verify.py", *args], check=True)
    sys.exit(0)


def same_fixture(file, directory):
    if (directory / file).read_bytes() != (HERE / file).read_bytes():
        raise ValueError(f"fixture drift in {directory / file}")


for d in opt.targets:
    print("EXECUTING", d, flush=True)
    if d == "spec":
        for file in ["snapshot.atto", "restart.atto", "reject.tsv", "restart.json"]:
            same_fixture(file, root(d) / "conformance/actor-init")
        run(d, "node", "--test", "tests/actor-init-contract.test.mjs")
    elif d == "c":
        run(d, "cargo", "build", "--locked", "--bin", "attoc-c")
        run(d, "cargo", "test", "--locked", "--test", "emit")
        subprocess.run(
            ["node", "tests/parity.mjs"],
            cwd=root(d),
            env={**os.environ, "ONLY": "actor_start_"},
            check=True,
            timeout=300,
        )
        run(d, sys.executable, HERE / "scalar/recovery.py", d)
    elif d == "llvm":
        run(d, "node", "compiler/actor-init/native.mjs")
        frontend = root(d) / "frontend"
        for command in [
            [
                "cargo",
                "test",
                "--locked",
                "--test",
                "actor_typed_start",
                "--test",
                "actor_handle_state",
            ],
            ["cargo", "build", "--locked", "--bin", "attoc"],
            ["node", "tests/actor_typed_start_guest.mjs"],
        ]:
            subprocess.run(command, cwd=frontend, check=True, timeout=1200)
        run(d, sys.executable, HERE / "scalar/recovery.py", d)
    elif d == "rs":
        run(d, "cargo", "test", "--locked", "--test", "actor_init")
        run(d, "cargo", "build", "--locked", "--bin", "attoc")
        run(
            d,
            sys.executable,
            HERE / "scalar/native.py",
            root("wasm") / "tests/actor-init/run.mjs",
            root("wasmtime") / "tests/actor-init/run.py",
        )
    elif d == "java":
        args = ["--root", opt.root.resolve()] if opt.root else []
        run(d, sys.executable, HERE / "verify.py", "--targets", "java", *args)
    elif d == "js":
        run(
            d,
            "node",
            "--test",
            "tests/worker-init.test.mjs",
            "tests/actor-worker.test.mjs",
            "tests/actor-memory-group.test.mjs",
        )
    elif d == "wasm":
        run(
            d,
            "node",
            "--test",
            "tests/actor-init/startup.test.mjs",
            "tests/browser-tenant-actor-types.test.mjs",
            "tests/browser-tenant-main-i64.test.mjs",
        )
    elif d == "wasmtime":
        run(d, sys.executable, "tests/actor-init/test_startup.py")
    elif d == "forge":
        run(d, "bash", "verification/actor_startup.sh")
    elif d == "net":
        same_fixture("snapshot.atto", root(d) / "compiler/actor-init")
        run(d, "bash", "compiler/actor-init/native.sh")
    elif d in ["rust", "cranelift"]:
        run(
            d,
            "cargo",
            "test",
            "--locked",
            "--test",
            "actor_init" if d == "rust" else "actor_scalar_profile_v1",
        )
    else:
        raise ValueError(d)
    print("PASSED", d, flush=True)
