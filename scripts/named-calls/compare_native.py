"""Compare two trusted native compiler builds. This check never runs a guest."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from matrix import dispatch_cases, inference_cases, shared_cases


def compile_case(compiler, source, llvm, case):
    output = source.with_suffix('.ll' if llvm else '.o')
    output.unlink(missing_ok=True)
    command = ([compiler, '--emit-nominal-llvm-v1', source, '-o', output] if llvm
               else [compiler, 'emit-hosted-nominal-object-v1', source])
    result = subprocess.run(command, capture_output=True, timeout=60)
    if 'control' not in case:
        code = case['expected'].get('code', '').encode()
        if (result.returncode <= 0 or not result.stderr or result.stdout or output.exists()
                or b'panicked' in result.stderr or code not in result.stderr):
            raise RuntimeError(case['id'], compiler, result.stderr)
        return None
    if result.returncode:
        raise RuntimeError(case['id'], compiler, result.stderr)
    data = output.read_bytes() if llvm else result.stdout
    if not data:
        raise RuntimeError(case['id'], compiler, 'empty output')
    return data


def compare(programs, compilers, source, llvm):
    accepted = rejected = 0
    digest = hashlib.sha256()
    for case in programs:
        source.write_text(case['source'])
        reference = compile_case(compilers[0], source, llvm, case)
        if compile_case(compilers[1], source, llvm, case) != reference:
            raise RuntimeError(case['id'], 'compiler outputs differ')
        if reference is None:
            rejected += 1
            continue
        source.write_text(case['control'])
        for compiler in compilers:
            if compile_case(compiler, source, llvm, case) != reference:
                raise RuntimeError(case['id'], compiler, 'control mismatch')
        accepted += 1
        digest.update(hashlib.sha256(reference).digest())
    return dict(identicalPairs=accepted, rejectedByBoth=rejected, outputDigest=digest.hexdigest())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('backend', choices=['llvm', 'cranelift'])
    parser.add_argument('baseline', type=Path)
    parser.add_argument('candidate', type=Path)
    parser.add_argument('--extras', action='store_true', help='also check inference and dispatch')
    args = parser.parse_args()
    compilers = [args.baseline.resolve(strict=True), args.candidate.resolve(strict=True)]
    if compilers[0].samefile(compilers[1]):
        parser.error('supply two separate compiler builds')
    profiles = {'shared': shared_cases}
    if args.extras:
        profiles.update(inference=inference_cases, dispatch=dispatch_cases)
    with TemporaryDirectory() as work:
        source = Path(work).resolve() / 'guest.atto'
        report = {name: compare(generate(), compilers, source, args.backend == 'llvm')
                  for name, generate in profiles.items()}
    print(json.dumps(report, indent=2))


if __name__ == '__main__':
    main()
