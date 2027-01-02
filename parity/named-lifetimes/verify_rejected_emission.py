#!/usr/bin/env python3
"""Exercise native compiler emission directly, bypassing replay adapters."""

import hashlib
import json
from pathlib import Path
import subprocess


def emission_command(backend, exporter, source, destination):
    """Build the direct compiler command from independently collected invocation data."""
    if backend not in {"llvm", "cranelift", "net"}:
        raise ValueError(f"unsupported native emission backend {backend}")
    if not exporter or not all(isinstance(arg, str) and arg for arg in exporter):
        raise ValueError("a direct compiler command is required")
    command = list(exporter)
    if backend == "llvm":
        command += ["--emit-nominal-llvm-v1", str(source), "-o", str(destination / "guest.ll")]
    elif backend == "cranelift":
        command += ["emit-hosted-nominal-object-v1", str(source)]
    else:
        root = next((parent for parent in source.parents
                     if (parent / ".atto.pkg.toml").is_file()), None)
        if root is None:
            raise ValueError(f"source has no declared package root: {source}")
        command += ["emit-owned-nominal-modules-csharp", str(source), "--root", str(root),
                    "--out", str(destination / "Guest.g.cs")]
    return command


def verify(backend, exporter, source, diagnostic, directory):
    """Require direct emission to reject before writing an artifact.

    The compiler executes in a fresh directory that is retained for inspection.
    Captured output and the invocation receipt live next to that directory.
    """
    if backend not in {"llvm", "cranelift", "net"}:
        raise ValueError(f"unsupported native emission backend {backend}")
    if not exporter or not diagnostic:
        raise ValueError("a direct compiler command and rejection diagnostic are required")

    source = Path(source).resolve(strict=True)
    directory = Path(directory).resolve(strict=True)
    destination = directory / "direct-emission"
    destination.mkdir()
    before = hashlib.sha256(source.read_bytes()).hexdigest()

    command = emission_command(backend, exporter, source, destination)

    receipt = {"backend": backend, "command": command, "cwd": str(destination),
               "source_sha256": before, "diagnostic": diagnostic}
    result = subprocess.run(command, cwd=destination, stdin=subprocess.DEVNULL,
                            capture_output=True, timeout=300)
    (directory / "direct-emit.stdout").write_bytes(result.stdout)
    (directory / "direct-emit.stderr").write_bytes(result.stderr)
    artifacts = sorted(str(entry.relative_to(destination))
                       for entry in destination.rglob("*"))
    changed = hashlib.sha256(source.read_bytes()).hexdigest() != before
    receipt.update(exit=result.returncode, stdout_bytes=len(result.stdout),
                   artifacts=artifacts, source_changed=changed,
                   diagnostic_found=diagnostic.encode("utf-8") in result.stderr)
    receipt["verified"] = (result.returncode == 1 and receipt["diagnostic_found"]
                           and not result.stdout and not artifacts and not changed)
    (directory / "direct-emit.json").write_text(json.dumps(receipt, indent=2) + "\n")
    if not receipt["verified"]:
        raise ValueError(f"direct {backend} rejection failed: exit={result.returncode}, "
                         f"stdout_bytes={len(result.stdout)}, artifacts={artifacts}, "
                         f"expected diagnostic present={receipt['diagnostic_found']}, "
                         f"source changed={changed}")
    return receipt
