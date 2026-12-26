"""Validate the corpus, optionally compile and execute via a backend adapter."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parent


def require(ok, message):
    if not ok:
        raise ValueError(message)


def validate(root):
    data = json.loads((root / "manifest.json").read_bytes())
    require(data["schema"] == "callable-virtual-v1" and
            data["status"] == "NOT_EXECUTED", "invalid contract")
    cases = data["cases"]
    positives = set()
    seen = set()
    for case in cases:
        name = case["id"]
        require(re.fullmatch("[a-z-]+", name) and name not in seen, name)
        seen.add(name)
        source = (root / (name + ".atto")).read_bytes()
        require(hashlib.sha256(source).hexdigest() == case["sha256"], name)
        if "exit" in case:
            require(set(case) == {"id", "sha256", "exit"} and
                    type(case["exit"]) is int and 0 <= case["exit"] <= 125, name)
            positives.add(name)
        else:
            require(set(case) == {"id", "sha256", "control", "reject"} and
                    case["control"] in positives and case["reject"].strip(), name)
    require(len(seen) == 39 and len(positives) == 21, "case inventory")
    require(seen == {p.stem for p in root.glob("*.atto")}, "unlisted source")
    return cases


def run(adapter, cases):
    for case in cases:
        name = case["id"]
        with TemporaryDirectory() as work:
            output = Path(work) / "guest"
            result = subprocess.run(
                [adapter, ROOT / (name + ".atto"), output],
                cwd=work, capture_output=True, timeout=60)
            if "exit" in case:
                require(result.returncode == 0 and output.is_file(), name + " compile")
                guest = subprocess.run([output], cwd=work, timeout=10)
                require(guest.returncode == case["exit"], name + " result")
            else:
                require(result.returncode == 1 and not output.exists() and
                        not output.is_symlink() and
                        result.stderr.decode().strip() == case["reject"],
                        name + " unexpected diagnostic or artifact")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--adapter", type=Path)
    options = parser.parse_args()
    checked = validate(ROOT)
    if options.adapter:
        run(options.adapter.resolve(strict=True), checked)
        print("39 adapter cases completed")
    else:
        print("39 fixtures validated. Guest execution NOT_EXECUTED")
