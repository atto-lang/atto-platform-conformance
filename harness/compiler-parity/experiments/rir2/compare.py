"""Compare untrusted counter traces. No inference about compiler provenance."""
import argparse
from pathlib import Path
import struct
import sys

# One row per atto-source.* repository. Mini can target pure kernels only.
COMPILERS = tuple("""atto c compcert cranelift forge gcc haskell hdl java js lean llvm
mini mlir net ocaml qbe realtime rs rust zig""".split())
EXTRA = ('wasmtime', 'js-wasm', 'java-native', 'net-native', 'rs-host', 'forge-llvm')
COUNT = 1_000_000
MASK = (1 << 64) - 1


def oracle():
    result = bytearray(16 * COUNT)
    state = 1
    for step in range(2 * COUNT):
        reverse = step >= COUNT
        i = 2 * COUNT - step if reverse else step + 1
        x = i * 0x9e3779b97f4a7c15 & MASK
        m = ((x << 17) | (x >> 47)) & MASK
        state = (((state ^ m) - m) if reverse else ((state + m) ^ m)) & MASK
        struct.pack_into('<Q', result, step * 8, state)
        if step == COUNT - 1 and state != 769974851575993129:
            raise RuntimeError('invalid forward oracle')
    if state != 1:
        raise RuntimeError('invalid recovery oracle')
    return result


def compare(path, expected):
    if path.is_symlink():
        return 'invalid symlink'
    if not path.exists():
        return 'missing'
    if not path.is_file():
        return 'invalid file'
    with path.open('rb') as src:
        data = src.read(len(expected) + 1)
    if len(data) != len(expected):
        return 'invalid length'
    if data == expected:
        return 'matched'
    pos = next(i for i, (a, b) in enumerate(zip(data, expected)) if a != b) // 8
    phase = 'forward' if pos < COUNT else 'recovery'
    return f'mismatch {phase} step {pos % COUNT + 1}'


def check(root, required, expected):
    lanes = COMPILERS + EXTRA
    unknown = sorted(p.name for p in root.glob('*.trace') if p.stem not in lanes)
    if unknown:
        raise ValueError(f'unknown traces {unknown}')
    failed = False
    for lane in lanes:
        status = compare(root / (lane + '.trace'), expected)
        print(lane, status)
        if status != 'matched' and (lane in required or status != 'missing'):
            failed = True
    return int(failed)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--require', nargs='+', choices=COMPILERS + EXTRA,
                        default=COMPILERS, help='explicit subset for a focused run')
    args = parser.parse_args()
    if not args.directory.is_dir():
        parser.error('trace directory required')
    try:
        sys.exit(check(args.directory, args.require, oracle()))
    except (ValueError, OSError) as error:
        parser.error(str(error))
