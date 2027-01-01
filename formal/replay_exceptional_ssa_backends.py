#!/usr/bin/env python3
"""Exact public compiler proof replay; never a compiler implementation certificate."""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
EXPECTED_REPOS = {"atto-lang/atto-source." + n for n in
                  ("rs", "java", "llvm", "net", "wasm", "forge", "cranelift", "js")}
SHA = re.compile(r"[0-9a-f]{40}")
PROOF = "dc46c18f7de14e9ca670a749dd01e0b3aca950c9"
TRANSCRIPT = "ed32e24a4c5f7a6b9d7eaf8cde4b120c10e3ce9d"
WANT = ["unsat"] * 6 + ["sat"] * 4

def blob(data):
    return hashlib.sha1(("blob %d\0" % len(data)).encode() + data).hexdigest()

def run(args, cwd, timeout=120):
    p = subprocess.run(args, cwd=cwd, env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
                       capture_output=True, text=True, check=True, timeout=timeout)
    return p.stdout.strip()

def validate(m):
    if set(m) != {"schema","scope","proof_blob","expected_blob","solver_results","backends"}:
        raise ValueError("invalid registry shape")
    if (m["schema"] != "atto.exceptional-ssa-cross-backend.v2"
        or m["scope"] != "Abstract model identity and replay only; not compiler refinement or guest parity."
        or m["proof_blob"] != PROOF or m["expected_blob"] != TRANSCRIPT
        or m["solver_results"] != WANT):
        raise ValueError("invalid model identity or outcomes")
    if not isinstance(m["backends"], list) or len(m["backends"]) != len(EXPECTED_REPOS):
        raise ValueError("incomplete backend registry")
    seen = set()
    for b in m["backends"]:
        if (set(b) != {"repo","ref","tree"} or b["repo"] not in EXPECTED_REPOS
            or b["repo"] in seen or not all(isinstance(b[k], str) and SHA.fullmatch(b[k])
                                           and b[k] != "0"*40 for k in ("ref","tree"))):
            raise ValueError("invalid backend identity")
        seen.add(b["repo"])

def main():
    m = json.loads((ROOT / "formal/exceptional-ssa/backends.json").read_text())
    validate(m)
    with tempfile.TemporaryDirectory(prefix="atto-ssa-") as directory:
        for b in m["backends"]:
            path = Path(directory) / b["repo"].split("/")[-1]
            path.mkdir()
            run(["git","init","-q"], path)
            run(["git","-c","credential.helper=","fetch","--quiet","--no-tags","--depth=1",
                 "https://github.com/" + b["repo"] + ".git",b["ref"]], path)
            run(["git","-c","core.hooksPath=/dev/null","checkout","--quiet","--detach","FETCH_HEAD"],path)
            if run(["git","rev-parse","HEAD"],path) != b["ref"] or run(["git","rev-parse","HEAD^{tree}"],path) != b["tree"]:
                raise RuntimeError("source identity mismatch")
            run(["git","fsck","--full","--no-reflogs"],path)
            proof = path / "verification/exceptional-ssa/exceptional_ssa.smt2"
            expected = path / "verification/exceptional-ssa/expected.txt"
            if blob(proof.read_bytes()) != PROOF or blob(expected.read_bytes()) != TRANSCRIPT:
                raise RuntimeError("model blob mismatch")
            p = subprocess.run(["z3","-smt2",str(proof)],capture_output=True,text=True,check=True,timeout=30)
            if p.stderr or p.stdout.splitlines() != WANT or expected.read_text().splitlines() != WANT:
                raise RuntimeError("solver transcript mismatch")
            print("EXCEPTIONAL_SSA_ABSTRACT_BACKEND_PASS",b["repo"],b["ref"],b["tree"],flush=True)
    print("EXCEPTIONAL_SSA_EIGHT_BACKEND_ABSTRACT_PASS",flush=True)

if __name__ == "__main__":
    main()
