#!/usr/bin/env python3
"""Collect ordinary compiler decisions, then check them in a separate process."""
import argparse
import csv
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "borrow-suspension"))
from check import ERRORS, POSITIVE
from verify_rejected_emission import emission_command, verify as verify_emission

# The v1 ownership graph omits declarations and return provenance.
CONTRACT = {
    "fail_compact": "E_LIFETIME_BINDING", "fail_comment": "E_LIFETIME_BINDING",
    "fail_arm": "E_LIFETIME_ORIGIN", "fail_local": "E_LIFETIME_ORIGIN",
    "fail_origin": "E_LIFETIME_ORIGIN", "fail_escape": "E_LIFETIME_ESCAPE",
    "fail_duplicate": "E_LIFETIME_BINDING", "fail_detached": "E_LIFETIME_BINDING",
    "fail_unbound": "E_LIFETIME_BINDING", "fail_positional": "E_LIFETIME_BINDING",
    "fail_moved": "E_USE_AFTER_MOVE_OR_DROP", "fail_deferred": "E_BORROWED_SUSPENDING_CALL",
}
EARLY = set(CONTRACT) - {"fail_moved"}
MOVED = {"fail_move", "fail_move_break", "fail_move_catch", "fail_moved"}
SUSPEND = {"fail_break", "fail_catch", "fail_sleep", "fail_await"}


# Ordinary compiler verdicts use the verified local diagnostic families.
# The independent source-contract categories above deliberately retain their
# historical lifetime-specific codes.
NAMED_COMPILER_OVERRIDES = {
    "java": {
        "fail_escape": "E_BORROW: cannot move",
        "fail_positional": "E_SYNTAX: a lifetime argument must use lt=name",
        "fail_moved": "E_MOVED:",
    },
    "net": {
        "fail_escape": "NET_NOMINAL_BORROW:",
        "fail_positional": "NET_NOMINAL_LIFETIME:",
        "fail_moved": "NET_NOMINAL_MOVED:",
    },
    "cranelift": {
        "fail_escape": "E_BORROW: take requires an owner",
        "fail_positional": "E_SYNTAX: E_LIFETIME: lifetime arguments must be named lt=name",
        "fail_moved": "E_MOVED: use after move: x",
    },
    "llvm": {
        "fail_escape": "E_BORROW: take requires an owner",
        "fail_positional": "E_SYNTAX: E_LIFETIME: lifetime arguments must be named lt=name",
        "fail_moved": "E_MOVED: use after move: x",
    },
}


def named_diagnostic(backend, name):
    if name not in CONTRACT:
        return None
    return NAMED_COMPILER_OVERRIDES[backend].get(
        name, "NET_NOMINAL_LIFETIME:" if backend == "net" else "E_LIFETIME:"
    )


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(source):
    return hashlib.sha256(source.read_bytes()).hexdigest()


def git(root, *args):
    return subprocess.check_output(["git", "-C", root, *args], text=True).strip()


def checkout(path, commit, tree):
    require(git(path, "rev-parse", "HEAD") == commit
            and git(path, "rev-parse", "HEAD^{tree}") == tree
            and not git(path, "status", "--porcelain", "--untracked-files=all"),
            f"unexpected revision or dirty tree in {path}")


def inventory(source, backend, commit):
    data = source.read_bytes()
    names = re.findall(rb"^(?:pub )?(?:susp )?fnc ([a-zA-Z0-9_]+)[(<]", data, re.M)
    require(names and len(names) == data.count(b"fnc ") == len(set(names)),
            f"unsupported function inventory in {source}")
    functions = [{"functionId": n, "function": name.decode("ascii")}
                 for n, name in enumerate(names, 1)]
    return {"schema": "atto-borrow-report-inventory-v1", "backend": backend,
            "compilerGitSha": commit,
            "sources": [{"sourceUnitId": 1, "sourcePath": str(source),
                         "sourceSha256": hashlib.sha256(data).hexdigest(),
                         "functions": functions}]}


def corpus(backend):
    ownership = HERE.parent / "borrow-suspension" / "fixtures"
    controls = dict.fromkeys(POSITIVE)
    controls.update(ERRORS[backend])
    require({p.stem for p in ownership.glob("*.atto")} == set(controls), "ownership corpus drift")
    for name, diagnostic in controls.items():
        yield "ownership", ownership / (name + ".atto"), diagnostic, 42
    named = (set(CONTRACT) - {"fail_deferred"}) | {"prefer", "long", "left", "conditional"}
    require({p.stem for p in (HERE / "fixtures").glob("*.atto")} == named, "lifetime corpus drift")
    for name in sorted(named):
        yield "named", HERE / "fixtures" / (name + ".atto"), named_diagnostic(backend, name), 42
    root = Path(os.environ["DEMO_ROOT"])
    with (HERE / "demos.tsv").open() as file:
        rows = list(csv.reader(file, delimiter="\t"))
    require(sorted(r[0] for r in rows) == ["cli", "graph", "nats", "pingora", "spin"], "demo inventory")
    for name, _, revision, tree, path, expected in rows:
        directory = (root / name).resolve()
        checkout(directory, revision, tree)
        yield "demo", directory / path, None, int(expected)


def run(command, log, env=None):
    result = subprocess.run(command, capture_output=True, timeout=300, env=env)
    log.write_bytes(result.stdout)
    log.with_suffix(log.suffix + ".stderr").write_bytes(result.stderr)
    return result.returncode


def validate_process(record, source, directory, diagnostic, expected):
    require(record["sha256"] == sha(source), "source changed")
    for key in ["check", "run"]:
        status = record[key]
        require(type(status) is int, f"bad {key} exit")
        if diagnostic:
            require(status == 1 and diagnostic in (directory / (key+".stderr")).read_text(),
                    f"missing {key} rejection {diagnostic}, exit {status}")
        else:
            require(status == (0 if key == "check" else expected), f"bad {key} exit {status}")


def validate_collection(manifest, backend, commit):
    require(manifest["schema"] == 1 and type(manifest["schema"]) is int
            and manifest["backend"] == backend and manifest["commit"] == commit,
            "wrong compiler collection identity")
    require(isinstance(manifest["collector_root"], str)
            and Path(manifest["collector_root"]).is_absolute(), "invalid collector root")
    for key in ("exporter", "driver"):
        args = manifest[key]
        require(isinstance(args, list) and args and all(isinstance(arg, str) and arg for arg in args),
                f"invalid collection {key}")
    exporter = manifest["exporter"]
    identity = manifest["compiler_artifact_sha256"]
    if backend in {"llvm", "cranelift"}:
        require(len(exporter) == 1 and Path(exporter[0]).is_absolute(), "invalid native compiler")
    elif backend == "net":
        require(len(exporter) == 2 and Path(exporter[0]).name in {"dotnet", "dotnet.exe"}
                and Path(exporter[1]).is_absolute(), "invalid .NET compiler")
    if backend != "java":
        require(isinstance(identity, str) and re.fullmatch("[0-9a-f]{64}", identity),
                "missing native compiler artifact identity")
    else:
        require(identity is None, "unexpected native compiler identity for JVM")
    return manifest


def native_compiler_artifact(exporter, backend):
    if backend == "java":
        return None
    return sha(Path(exporter[-1]))


def validate_emitter_rejection(args, directory, source, diagnostic, collection):
    receipt = json.loads((directory / "direct-emit.json").read_text())
    destination = Path(collection["collector_root"]) / source.stem / "direct-emission"
    command = emission_command(args.backend, collection["exporter"], source.resolve(), destination)
    inspected = directory / "direct-emission"
    require(receipt["verified"] is True and receipt["backend"] == args.backend
            and receipt["source_sha256"] == sha(source)
            and type(receipt["exit"]) is int and receipt["exit"] == 1
            and type(receipt["stdout_bytes"]) is int and receipt["stdout_bytes"] == 0
            and receipt["source_changed"] is False and receipt["artifacts"] == []
            and receipt["command"] == command and receipt["cwd"] == str(destination)
            and receipt["diagnostic"] == diagnostic and receipt["diagnostic_found"] is True
            and (directory / "direct-emit.stdout").read_bytes() == b""
            and diagnostic in (directory / "direct-emit.stderr").read_text()
            and inspected.is_dir() and not inspected.is_symlink() and not any(inspected.iterdir()),
            "invalid emitter rejection")


def process_commands(driver, backend, source, kind):
    flags = ["--strict-atto-standalone"] if kind == "demo" and backend == "java" else []
    prefix = [*driver, *flags]
    return {"check": [*prefix, "--check", str(source)], "run": [*prefix, str(source)]}


def collect(args, directory, source, diagnostic, expected, kind):
    directory.mkdir()
    flags = ["--strict-atto-standalone"] if kind == "demo" and args.backend == "java" else []
    commands = process_commands(args.driver, args.backend, source, kind)
    record = {"sha256": sha(source), "commit": args.commit, "backend": args.backend,
              "commands": commands}
    env = os.environ.copy()
    if diagnostic:
        cache = directory / "reject-cache"
        for key in ["ATTO_NET_SOURCE_CACHE", "ATTO_LLVM_NOMINAL_CACHE", "ATTO_CRANELIFT_REPLAY_CACHE"]:
            env[key] = str(cache)
    record["check"] = run(commands["check"], directory / "check", env)
    require(sha(source) == record["sha256"], "source changed during check")
    record["run"] = run(commands["run"], directory / "run", env)
    if diagnostic:
        if args.backend != "java":
            verify_emission(args.backend, args.exporter, source, diagnostic, directory)
        outputs = [p.name for p in cache.rglob("*") if p.is_file() and p.suffix != ".lock"]
        require(not outputs, f"rejected build left artifacts in driver cache {outputs}")
    (directory / "local.json").write_text(json.dumps(record))
    validate_process(record, source, directory, diagnostic, expected)
    if source.stem not in EARLY:
        export = [*args.exporter, "--emit-borrow-report", source, "--out", directory / "report.jsonl",
                  "--compiler-git-sha", args.commit, *flags]
        require(run(export, directory / "export") == 0, "compiler export failed")
        require(sha(source) == record["sha256"], "source changed during export")


def verify_graph(rows, expected, name, diagnostic):
    summary = rows[-1]["summary"]
    functions = expected["sources"][0]["functions"]
    require(summary["level"] == "L3-cross-check" and summary["records"] == len(functions)
            and summary["counts"] == {"AGREE": len(functions)} and summary["failures"] == 0
            and summary["sourceInventoryChecked"] is True and summary["requireMir"] is True
            and summary["requireAgreement"] is True and summary["allowStricter"] is False,
            "incomplete comparison")
    require(sorted(r["function"] for r in rows[:-1]) == sorted(f["function"] for f in functions),
            "missing or duplicate functions")
    rejected = []
    for row in rows[:-1]:
        require(row["class"] == "AGREE" and row["fails"] is False and row["mirUnavailable"] is None
                and row["backend"] == expected["backend"] and row["compilerGitSha"] == expected["compilerGitSha"]
                and row["sourcePath"] == expected["sources"][0]["sourcePath"]
                and row["local"]["verdict"] == row["canonical"]["verdict"], "unverified function")
        if row["canonical"]["verdict"] == "reject":
            require(row["canonical"]["class"] == "SEMANTIC", "adapter error is not a semantic result")
            rejected.append((row["function"], row["canonical"]["code"]))
        else:
            require(row["canonical"]["verdict"] == "accept", "missing verdict")
    code = ("E_USE_AFTER_MOVE_OR_DROP" if name in MOVED else "E_SUSPEND_WITH_LIVE_LOAN"
            if name in SUSPEND else "E_BORROW_CONFLICT" if name == "fail_read_move" else None)
    require(bool(code) == bool(diagnostic) and rejected == ([("main", code)] if code else []),
            f"ordinary and graph outcomes disagree {rejected}")
    return len(functions)


def compare(args, directory, source, diagnostic, expected, kind, collection):
    record = json.loads((directory / "local.json").read_text())
    require(record["commit"] == args.commit and record["backend"] == args.backend, "wrong compiler")
    require(record["commands"] == process_commands(collection["driver"], args.backend, source, kind),
            "wrong check or ordinary execution command")
    validate_process(record, source, directory, diagnostic, expected)
    if diagnostic and args.backend != "java":
        validate_emitter_rejection(args, directory, source, diagnostic, collection)
    name = source.stem
    if kind != "ownership" or name == "fail_deferred":
        log = directory / "contract.json"
        rc = run([args.verifier, "source-contract", source], log)
        require(rc == int(bool(diagnostic)) and sha(source) == record["sha256"], "source checker failed")
        require(json.loads(log.read_text()) == {
            "schema": "atto-borrow-source-contract-v1", "sourcePath": str(source),
            "verdict": "reject" if diagnostic else "accept", "code": CONTRACT.get(name)},
            "source contract mismatch")
    if name in EARLY:
        require(diagnostic and name in CONTRACT, "early rejection requires source check")
        return 0
    inv, log = directory / "inventory.json", directory / "comparison.jsonl"
    spec = inventory(source, args.backend, args.commit)
    inv.write_text(json.dumps(spec))
    rc = run([args.verifier, "cross-check", directory / "report.jsonl", "--source-inventory", inv,
              "--require-mir", "--require-agreement"], log)
    require(rc == 0 and sha(source) == record["sha256"], "Rust graph comparison failed")
    return verify_graph([json.loads(line) for line in log.read_bytes().splitlines()], spec, name, diagnostic)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=["collect", "compare"])
    parser.add_argument("backend", choices=ERRORS)
    parser.add_argument("commit")
    parser.add_argument("out", type=Path)
    parser.add_argument("--verifier", type=Path)
    parser.add_argument("--exporter", type=json.loads)
    parser.add_argument("--driver", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    require(re.fullmatch("[0-9a-f]{40}", args.commit), "compiler revision")
    local = args.phase == "collect"
    if local:
        require(args.driver and args.exporter and not args.verifier, "separate compiler stage required")
        args.out.mkdir()
        collection = validate_collection(dict(schema=1, backend=args.backend, commit=args.commit,
                                              collector_root=str(args.out.resolve()), exporter=args.exporter,
                                              driver=args.driver,
                                              compiler_artifact_sha256=native_compiler_artifact(args.exporter, args.backend)),
                                         args.backend, args.commit)
        (args.out / "collection.json").write_text(json.dumps(collection, sort_keys=True))
    else:
        require(args.verifier and not args.driver and not args.exporter, "separate verifier stage required")
        collection = validate_collection(json.loads((args.out / "collection.json").read_text()),
                                         args.backend, args.commit)
    failures, functions, digests = [], 0, {}
    for kind, source, diagnostic, expected in corpus(args.backend):
        directory = args.out / source.stem
        require(source.stem not in digests, "duplicate case")
        digests[source.stem] = sha(source)
        try:
            if local:
                collect(args, directory, source, diagnostic, expected, kind)
            else:
                functions += compare(args, directory, source, diagnostic, expected, kind, collection)
        except (OSError, ValueError, KeyError, IndexError, subprocess.TimeoutExpired) as exc:
            failures.append(source.name)
            print(f"{source.name} failed {exc}", file=sys.stderr, flush=True)
    if local:
        require(native_compiler_artifact(args.exporter, args.backend) == collection["compiler_artifact_sha256"],
                "native compiler artifact changed during collection")
    print(json.dumps(dict(phase=args.phase, backend=args.backend, commit=args.commit,
                          functions=functions, failures=failures, sources=digests)))
    return int(bool(failures) or len(digests) != 36 or (not local and functions != 41))


if __name__ == "__main__":
    sys.exit(main())
