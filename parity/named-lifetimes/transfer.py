"""Exchange compiler evidence between isolated CI jobs."""
import argparse
import base64
import hashlib
import json
from pathlib import Path

from cross_check import EARLY, ERRORS, corpus, require, sha, validate_collection


def files_for(name, backend, rejected):
    names = {"local.json", "check", "check.stderr", "run", "run.stderr"}
    if name not in EARLY:
        names.update({"export", "export.stderr", "report.jsonl"})
    if rejected and backend != "java":
        names.update({"direct-emit.json", "direct-emit.stdout", "direct-emit.stderr"})
    return names


def regular_bytes(path):
    require(path.is_file() and not path.is_symlink(), f"expected regular evidence file {path}")
    return path.read_bytes()


def pack(root, backend, revision, platform):
    collection = regular_bytes(root / "collection.json")
    manifest = validate_collection(json.loads(collection), backend, revision)
    require(manifest["collector_root"] == str(root.resolve()), "wrong collector directory")
    records = {}
    for _, source, diagnostic, _ in corpus(backend):
        name = source.stem
        case = root / name
        require(not case.is_symlink() and case.is_dir(), f"missing case {name}")
        files = files_for(name, backend, bool(diagnostic))
        emission = None
        if "direct-emit.json" in files:
            empty = case / "direct-emission"
            require(empty.is_dir() and not empty.is_symlink(), "missing rejection directory")
            emission = [p.name for p in empty.iterdir()]
            require(not emission,
                    "rejected emission was not empty")
        require(name not in records, "duplicate case")
        payload = {f: base64.b64encode(regular_bytes(case / f)).decode("ascii") for f in sorted(files)}
        records[name] = {"sha256": sha(source), "files": payload, "emission": emission}
    require(len(records) == 36, "incomplete local collection")
    return {"schema": 2, "backend": backend, "compiler": revision, "platform": platform,
            "collection": base64.b64encode(collection).decode("ascii"), "cases": records}


def unpack(bundle, root, backend, revision, platform):
    require(type(bundle["schema"]) is int and bundle["schema"] == 2 and bundle["backend"] == backend
            and bundle["compiler"] == revision and bundle["platform"] == platform,
            "wrong evidence scope")
    collection = base64.b64decode(bundle["collection"], validate=True)
    validate_collection(json.loads(collection), backend, revision)
    pending = dict(bundle["cases"])
    require(len(pending) == 36, "incomplete transfer")
    root.mkdir()
    (root / "collection.json").write_bytes(collection)
    for _, source, diagnostic, _ in corpus(backend):
        # Only local inventory names can select destination directories and files.
        case = root / source.stem
        record = pending.pop(source.stem)
        require(record["sha256"] == sha(source), "source changed between jobs")
        files = files_for(source.stem, backend, bool(diagnostic))
        require(set(record["files"]) == files, "unexpected or missing evidence")
        case.mkdir()
        if "direct-emit.json" in files:
            # Preserve the explicitly inspected empty directory across artifact transfer.
            require(record["emission"] == [], "emitter left artifacts")
            (case / "direct-emission").mkdir()
        for f in files:
            (case / f).write_bytes(base64.b64decode(record["files"][f], validate=True))
    require(not pending, "unmatched cases")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["pack", "unpack"])
    parser.add_argument("backend", choices=ERRORS)
    parser.add_argument("revision")
    parser.add_argument("platform")
    parser.add_argument("directory", type=Path)
    parser.add_argument("bundle", type=Path)
    args = parser.parse_args()
    scope = args.directory, args.backend, args.revision, args.platform
    if args.action == "pack":
        data = json.dumps(pack(*scope), sort_keys=True).encode()
        with args.bundle.open("xb") as dest:
            dest.write(data)
    else:
        data = regular_bytes(args.bundle)
        unpack(json.loads(data), *scope)
    print(f"{args.action} {args.backend} evidence sha256={hashlib.sha256(data).hexdigest()}")


if __name__ == "__main__":
    main()
