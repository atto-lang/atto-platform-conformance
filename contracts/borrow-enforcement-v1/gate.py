"""Minimum coverage checks on observations supplied by an independent runner."""
import csv
import hashlib
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
REFERENCE = "atto-lang/atto-borrow-checker.rs"
NAME = re.compile(r"atto-source\.[a-z0-9][a-z0-9._-]*")


def required_repositories(live):
    observed = {name for name in live if name.startswith("atto-source.")}
    floor = set((HERE / "compiler-inventory.txt").read_text().splitlines())
    if not observed or not floor or not all(map(NAME.fullmatch, observed | floor)):
        raise ValueError("missing or invalid compiler inventory")
    return observed | floor


def qualification_source(row):
    # The two archived write-loan cases are bound to historical guest receipts.
    # Applying their digests to modern source would recycle unrelated evidence.
    if row["id"] in {"BCV1-007", "BCV1-008"}:
        return HERE / "current" / (row["id"] + ".atto")
    return HERE.parents[1] / row["fixture"]


def cases():
    with (HERE.parent / "borrow-checker-v1.tsv").open() as stream:
        rows = list(csv.DictReader(stream, delimiter="\t"))
    result = {}
    for row in rows:
        path = qualification_source(row)
        result[row["id"]] = (hashlib.sha256(path.read_bytes()).hexdigest(), row["oracle"])
    if len(rows) != len(result) or len(result) < 40:
        raise ValueError("incomplete or duplicate baseline")
    return result


def check(live, observations):
    """Fail on the first mismatch. This function cannot authenticate a producer."""
    baseline = cases()
    remaining = {(repo, case) for repo in required_repositories(live) for case in baseline}
    for row in observations:
        key = row["repository"], row["case"]
        if key not in remaining:
            raise ValueError(f"duplicate or unknown observation {key}")
        remaining.remove(key)
        digest, oracle = baseline[key[1]]
        if (row["compiler_check"] != "in-pass" or row["compiler_reference_access"] is not False
                or row["reference"] != REFERENCE or row["reference_stage"] != "standalone"):
            raise ValueError(f"compiler verification boundary violated {key}")
        if row["compiler_input"] != digest or row["reference_input"] != digest:
            raise ValueError(f"different source bytes {key}")
        if row["coverage"] != "complete" or row["cross_check"] != "AGREE":
            raise ValueError(f"unverified ownership coverage {key}")
        if row["local"] != oracle or row["canonical"] != oracle:
            raise ValueError(f"diagnostic or verdict mismatch {key}")
        passed = oracle == "RETURNS_42"
        if (type(row["compiler_exit"]) is not int or row["compiler_exit"] != (0 if passed else 1)
                or type(row["artifact_bytes"]) is not int or row["artifact_bytes"] < 0
                or (row["artifact_bytes"] > 0) != passed
                or (passed and type(row["guest_exit"]) is not int)
                or row["guest_exit"] != (42 if passed else None)):
            raise ValueError(f"incorrect build, emission or execution {key}")
    if remaining:
        raise ValueError(f"{len(remaining)} observations missing, first {min(remaining)}")
