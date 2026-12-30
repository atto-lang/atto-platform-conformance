#!/usr/bin/env python3
"""Check ownership diagnostics and run the accepted sources with a pinned adapter."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
POSITIVE = ("pass_implicit", "pass_explicit", "pass_sleep", "pass_joined_owned",
            "pass_await", "pass_break", "pass_catch")
NATIVE = {
    "fail_move_break": "E_NOMINAL_SOURCE: E_MOVED: use after move: p",
    "fail_move_catch": "E_NOMINAL_SOURCE: E_MOVED: use after move: p",
    "fail_break": "E_BORROW_ACROSS_SUSPENSION",
    "fail_catch": "E_BORROW_ACROSS_SUSPENSION",
    "fail_move": "E_NOMINAL_SOURCE: E_MOVED: use after move: p",
    "fail_read_move": "E_NOMINAL_SOURCE: E_BORROW: take requires an owner",
    "fail_deferred": "E_BORROW_SUSP_CALL_REQUIRES_IMMEDIATE_AWAIT",
    "fail_await": "E_BORROW_ACROSS_SUSPENSION",
    "fail_sleep": "E_BORROW_ACROSS_SUSPENSION",
}
ERRORS = {
    "llvm": NATIVE,
    "cranelift": NATIVE,
    "java": {
        "fail_move_break": "E_MOVED:",
        "fail_move_catch": "E_MOVED:",
        "fail_break": "E_LOAN_SUSPEND:",
        "fail_catch": "E_LOAN_SUSPEND:",
        "fail_move": "E_MOVED:",
        "fail_read_move": "E_BORROW: cannot move",
        "fail_deferred": "parameter 'p' of continuation-backed callable",
        "fail_await": "E_LOAN_SUSPEND:",
        "fail_sleep": "E_LOAN_SUSPEND:",
    },
    "net": {
        "fail_move_break": "NET_NOMINAL_MOVED:",
        "fail_move_catch": "NET_NOMINAL_MOVED:",
        "fail_break": "await cannot preserve a scoped active loan",
        "fail_catch": "await cannot preserve a scoped active loan",
        "fail_move": "NET_NOMINAL_MOVED:",
        "fail_read_move": "cannot move an owner borrowed by an active loan",
        "fail_deferred": "suspending call borrowing a parameter or receiver must be awaited immediately",
        "fail_await": "E_BORROW_ACROSS_SUSPENSION",
        "fail_sleep": "E_BORROW_ACROSS_SUSPENSION",
    },
}


def run(command):
    try:
        result = subprocess.run(command, capture_output=True, timeout=180)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return {"status": None, "error": str(exc)}
    return {"status": result.returncode,
            "stdout": result.stdout.decode(errors="replace"),
            "stderr": result.stderr.decode(errors="replace")}


def evaluate(path, command, diagnostic):
    source = path.read_bytes()
    check = run([*command, "--check", str(path)])
    row = {"case": path.stem, "sha256": hashlib.sha256(source).hexdigest(),
           "check": check, "expected_diagnostic": diagnostic}
    if diagnostic is not None:
        # A parser failure, a missing tool or a crash is never a semantic rejection.
        ok = (check["status"] == 1 and diagnostic in check["stderr"])
    elif check["status"] == 0 and path.read_bytes() == source:
        row["guest"] = run([*command, str(path)])
        ok = row["guest"]["status"] == 42
    else:
        ok = False
    row["ok"] = ok and path.read_bytes() == source
    return row


def main(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("backend", choices=ERRORS)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args(argv)
    if not args.command:
        parser.error("supply a compiler adapter and its platform flags")
    cases = dict.fromkeys(POSITIVE)
    cases.update(ERRORS[args.backend])
    fixtures = HERE / "fixtures"
    if {p.stem for p in fixtures.glob("*.atto")} != set(cases):
        parser.error("fixture inventory does not match expected cases")
    rows = [evaluate(fixtures / (name + ".atto"), args.command, diagnostic)
            for name, diagnostic in cases.items()]
    print(json.dumps({"backend": args.backend, "scope": "source and guest",
                      "results": rows}, indent=2))
    return 0 if all(row["ok"] for row in rows) else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
