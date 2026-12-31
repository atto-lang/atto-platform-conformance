"""Minimum coverage checks on observations supplied by an independent runner."""
import csv
import hashlib
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
REFERENCE = "atto-lang/atto-borrow-checker.rs"
NAME = re.compile(r"atto-source\.[a-z0-9][a-z0-9._-]*")
REVISION = re.compile(r"[0-9a-f]{40}")
SHA256 = re.compile(r"[0-9a-f]{64}")
PATH_NAME = re.compile(r"[a-z][a-z0-9._-]*")
REQUIRED_PATHS = {"check", "ordinary"}
MODE_CENSUS = REQUIRED_PATHS | {"direct-run", "debug", "optimized", "incremental",
                               "linked-package", "cached"}
EXECUTABLE_IDENTITIES = {"compiler", "runtime", "reference"}
IDENTITIES = EXECUTABLE_IDENTITIES | {"spec", "contract"}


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


def valid_hash(value, pattern=SHA256):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def validate_identities(row, key):
    identities = row["identities"]
    if set(identities) != IDENTITIES:
        raise ValueError(f"missing source or tool identity {key}")
    for name, identity in identities.items():
        # Compiler-owned runtimes can be Git-pinned; an external runtime can
        # instead carry its exact released version and executable inventory hash.
        if name == "runtime" and set(identity) == {"version", "sha256"}:
            if (not isinstance(identity["version"], str) or not identity["version"].strip()
                    or not valid_hash(identity["sha256"])):
                raise ValueError(f"invalid released runtime identity {key}")
            continue
        fields = {"revision", "tree"}
        if name in EXECUTABLE_IDENTITIES:
            fields.add("sha256")
        if (set(identity) != fields
                or not valid_hash(identity["revision"], REVISION)
                or not valid_hash(identity["tree"], REVISION)
                or (name in EXECUTABLE_IDENTITIES and not valid_hash(identity["sha256"]))):
            raise ValueError(f"invalid {name} identity {key}")
    return identities


def validate_independence(row, key):
    boundary = row["boundary"]
    for field in ("compiler_environment", "reference_environment", "build_dependencies_sha256",
                  "linked_objects_sha256", "subprocesses_sha256", "entrypoint_inventory_sha256"):
        if not valid_hash(boundary[field]):
            raise ValueError(f"missing independent boundary evidence {field} {key}")
    if boundary["compiler_environment"] == boundary["reference_environment"]:
        raise ValueError(f"compiler and reference must have isolated environments {key}")
    comparison = row["comparison"]
    for field in ("inventory_sha256", "compiler_report_sha256", "reference_receipt_sha256"):
        if not valid_hash(comparison[field]):
            raise ValueError(f"missing comparison evidence {field} {key}")
    if (comparison["inventory_checked"] is not True or comparison["require_mir"] is not True
            or comparison["require_agreement"] is not True
            or type(comparison["functions_expected"]) is not int or comparison["functions_expected"] <= 0
            or type(comparison["functions_agreed"]) is not int
            or comparison["functions_agreed"] != comparison["functions_expected"]):
        raise ValueError(f"incomplete independent comparison {key}")
    return boundary["entrypoint_inventory_sha256"]


def artifact_inventory(artifacts, key, mode):
    """Validate destination entries, including empty files and directories."""
    if not isinstance(artifacts, list):
        raise ValueError(f"missing artifact inventory {key} {mode}")
    entries = {}
    for item in artifacts:
        path, kind = item["path"], item["kind"]
        if (not isinstance(path, str) or not path or path.startswith("/") or "\\" in path or "\0" in path
                or any(part in {"", ".", ".."} for part in path.split("/")) or path in entries):
            raise ValueError(f"invalid artifact path {key} {mode}")
        size = item["bytes"]
        if type(size) is not int or size < 0 or kind not in {"file", "directory"}:
            raise ValueError(f"invalid artifact entry {key} {mode}")
        if ((kind == "file" and not valid_hash(item["sha256"]))
                or (kind == "directory" and (size != 0 or item["sha256"] is not None))):
            raise ValueError(f"invalid artifact bytes {key} {mode}")
        entries[path] = item
    return entries


def validate_paths(row, digest, oracle, key):
    paths = row["entrypoints"]
    if (not isinstance(paths, dict) or not MODE_CENSUS <= paths.keys()
            or not all(PATH_NAME.fullmatch(mode) for mode in paths)):
        raise ValueError(f"incomplete entrypoint census {key}")
    kinds = {}
    ordinary_bytes = None
    passed = oracle == "RETURNS_42"
    for mode, record in paths.items():
        if not valid_hash(record["receipt_sha256"]):
            raise ValueError(f"missing entrypoint receipt {key} {mode}")
        if record["status"] == "not-present":
            if mode in REQUIRED_PATHS or set(record) != {"status", "receipt_sha256"}:
                raise ValueError(f"invalid absent entrypoint {key} {mode}")
            kinds[mode] = "not-present"
            continue
        if record["status"] != "executed":
            raise ValueError(f"entrypoint was not executed {key} {mode}")
        kind = record["kind"]
        if (kind not in {"check", "build-run"}
                or (mode in MODE_CENSUS and kind != ("check" if mode == "check" else "build-run"))):
            raise ValueError(f"wrong entrypoint kind {key} {mode}")
        kinds[mode] = kind
        if (record["source_sha256"] != digest or record["local"] != oracle
                or record["compiler_binary_sha256"] != row["identities"]["compiler"]["sha256"]
                or record["destination_empty_before"] is not True
                or type(record["compiler_exit"]) is not int
                or record["compiler_exit"] != (0 if passed else 1)):
            raise ValueError(f"wrong compiler decision or input {key} {mode}")
        entries = artifact_inventory(record["artifacts"], key, mode)
        guest_exit = record["guest_exit"]
        executed = record["executed_artifact"]
        if not passed or kind == "check":
            if entries or guest_exit is not None or executed is not None:
                raise ValueError(f"unexpected output or execution {key} {mode}")
        else:
            artifact = entries.get(executed["path"]) if isinstance(executed, dict) else None
            if (artifact is None or artifact["kind"] != "file" or artifact["bytes"] <= 0
                    or executed["sha256"] != artifact["sha256"]
                    or type(guest_exit) is not int or guest_exit != 42):
                raise ValueError(f"missing verified guest execution {key} {mode}")
        if mode == "ordinary":
            ordinary_bytes = sum(item["bytes"] for item in entries.values())
            if record["compiler_exit"] != row["compiler_exit"] or guest_exit != row["guest_exit"]:
                raise ValueError(f"ordinary process verdict mismatch {key}")
    if ordinary_bytes != row["artifact_bytes"]:
        raise ValueError(f"ordinary artifact census mismatch {key}")
    return kinds


def check(live, observations):
    """Fail on the first mismatch. This function cannot authenticate a producer."""
    baseline = cases()
    remaining = {(repo, case) for repo in required_repositories(live) for case in baseline}
    per_compiler = {}
    reference_identity = None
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
        try:
            identities = validate_identities(row, key)
            entrypoint_inventory = validate_independence(row, key)
            paths = validate_paths(row, digest, oracle, key)
        except (KeyError, TypeError, AttributeError) as exc:
            raise ValueError(f"missing or malformed evidence {key}") from exc
        shared = {name: identities[name] for name in ("spec", "contract", "reference")}
        if reference_identity is None:
            reference_identity = shared
        elif reference_identity != shared:
            raise ValueError(f"reference or language contract changed during qualification {key}")
        observed = identities["compiler"], identities["runtime"], entrypoint_inventory, paths
        if per_compiler.setdefault(key[0], observed) != observed:
            raise ValueError(f"compiler, runtime or entrypoint inventory drift {key}")
    if remaining:
        raise ValueError(f"{len(remaining)} observations missing, first {min(remaining)}")
