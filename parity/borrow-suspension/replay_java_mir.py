#!/usr/bin/env python3
"""Strictly compare Java ownership exports with the canonical Rust verifier."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess

from check import POSITIVE, NATIVE

FIXTURES = Path(__file__).resolve().parent / "fixtures"


def inventory(source, commit):
    # Independent of the exporter. These small sources contain top-level
    # functions only. Reject unfamiliar declaration layouts and empty files.
    data = source.read_bytes()
    names = re.findall(rb"^(?:pub )?(?:susp )?fnc ([a-zA-Z0-9_]+)\(", data, re.M)
    if not names or len(names) != data.count(b"fnc ") or len(set(names)) != len(names):
        raise ValueError(f"unsupported top-level function inventory in {source}")
    functions = [{"functionId": i, "function": name.decode("ascii")}
                 for i, name in enumerate(names, 1)]
    return {"schema": "atto-borrow-report-inventory-v1", "backend": "java",
            "compilerGitSha": commit,
            "sources": [{"sourceUnitId": 1, "sourcePath": str(source),
                         "sourceSha256": hashlib.sha256(data).hexdigest(),
                         "functions": functions}]}


def complete_receipt(log, expected):
    """Require affirmative, per-function evidence even on a successful exit."""
    try:
        rows = [json.loads(line) for line in log.read_bytes().splitlines()]
        summary = rows.pop()["summary"]
        source = expected["sources"][0]
        names = sorted(item["function"] for item in source["functions"])
        return (summary["level"] == "L3-cross-check"
                and summary["records"] == len(names)
                and summary["counts"] == {"AGREE": len(names)}
                and summary["failures"] == 0
                and summary["requireMir"] is True
                and summary["requireAgreement"] is True
                and summary["sourceInventoryChecked"] is True
                and sorted(row["function"] for row in rows) == names
                and all(row["backend"] == "java"
                        and row["compilerGitSha"] == expected["compilerGitSha"]
                        and row["sourcePath"] == source["sourcePath"]
                        and row["class"] == "AGREE" and row["fails"] is False
                        and row["mirUnavailable"] is None
                        and row["canonical"]["verdict"] in ("accept", "reject")
                        and row["canonical"]["verdict"] == row["local"]["verdict"]
                        for row in rows))
    except (ValueError, IndexError, KeyError, TypeError):
        return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compiler", required=True, type=Path, help="clean Java checkout")
    parser.add_argument("--classpath", required=True, help="built compiler and dependencies")
    parser.add_argument("--verifier", required=True, help="atto-borrow-conform executable")
    parser.add_argument("--out", type=Path, required=True, help="new report directory")
    args = parser.parse_args()
    git = ["git", "-C", str(args.compiler)]
    if subprocess.check_output([*git, "status", "--porcelain"]):
        parser.error("compiler checkout has changes")
    commit = subprocess.check_output([*git, "rev-parse", "HEAD"], text=True).strip()
    args.out.mkdir(parents=True)
    sources = sorted(FIXTURES.glob("*.atto"))
    if {p.stem for p in sources} != set(POSITIVE) | set(NATIVE):
        parser.error("fixture inventory does not match expected cases")
    failures = []
    for source in sources:
        inv = args.out / (source.stem + ".inventory.json")
        report = args.out / (source.stem + ".jsonl")
        log = args.out / (source.stem + ".log")
        expected = inventory(source, commit)
        inv.write_text(json.dumps(expected, indent=2) + "\n")
        subprocess.run(["java", "-cp", args.classpath, "dev.oreslang.types.BorrowReportCli",
                        "--emit-borrow-report", str(source), "--out", str(report),
                        "--compiler-git-sha", commit], check=True, timeout=60)
        with log.open("wb") as receipt:
            run = subprocess.run([args.verifier, "cross-check", str(report),
                                  "--source-inventory", str(inv), "--require-mir",
                                  "--require-agreement"], stdout=receipt,
                                 stderr=subprocess.STDOUT, timeout=60)
        verified = (run.returncode == 0 and complete_receipt(log, expected)
                    and inventory(source, commit) == expected)
        if not verified:
            failures.append(source.name)
        print(f"{source.name} verifier_exit={run.returncode} verified={verified}")
    print(f"verified_sources={len(sources) - len(failures)}/{len(sources)}")
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())
