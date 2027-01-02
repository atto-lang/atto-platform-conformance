"""Run a single backend over the expanded struct suite in a fresh directory."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from static_overloads import expanded, fingerprint


def run(*args, limit=240, **kw):
    p = subprocess.run(args, capture_output=True, text=True, timeout=limit, **kw)
    if p.returncode:
        raise RuntimeError((args[:4], p.returncode, p.stdout[-1000:], p.stderr[-1800:]))
    return p.stdout.splitlines()


def compare(entries, rows, mode):
    if len(rows) != len(entries):
        raise ValueError((mode, len(rows), 'expected', len(entries)))
    failures = [(key, want, got) for (key, want), got in zip(entries, rows) if want != got]
    if failures:
        raise ValueError((mode, len(failures), failures[:8]))


def direct(root, cp, items, native):
    report = run('java', '-cp', cp, 'dev.oreslang.compiler.StructImageInputs', root, str(len(items)))
    compare([(key, f'{i} {e if isinstance(e, str) else "OK"}')
             for i, (key, _, e) in enumerate(items)], report, 'direct compiler')
    positives = [i for i, (_, _, e) in enumerate(items) if isinstance(e, int)]
    classes = root / 'classes'
    classes.mkdir()
    sources = sorted((root/'units').rglob('*.java'))
    if len(sources) != len(positives) + 1:
        raise ValueError('unexpected emitted unit count')
    run('java', '-m', 'jdk.compiler/com.sun.tools.javac.Main', '-proc:none', '-g:none',
        '--limit-modules', 'java.base', '-d', classes, *sources)
    shutil.rmtree(root / 'units')
    for p in root.glob('*.atto'):
        p.unlink()
    ids = [str(i) for i in reversed(positives)]
    expected = [(items[i][0], str(items[i][2])) for i in reversed(positives)]
    compare(expected, run('java','-Xint','--limit-modules','java.base','-cp',classes,'StructSuite',*ids), 'JVM')
    if native:
        binary = root / 'struct-suite'
        run('native-image', '--no-fallback', '-O1', '-J-Xmx5g', '-cp', classes,
            'StructSuite', '-o', binary, limit=900)
        shutil.rmtree(classes)
        if binary.read_bytes()[:4] != b'\x7fELF':
            raise ValueError('Native Image did not produce a Linux ELF')
        print('Native Image SHA256', hashlib.sha256(binary.read_bytes()).hexdigest())
        with tempfile.TemporaryDirectory() as isolated:
            target = Path(isolated) / 'suite'
            shutil.copy2(binary, target)
            compare(expected, run(target,*ids,env={'PATH':os.defpath},cwd=isolated), 'Native Image')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=['jvm','native-image','truffle','jit','hybrid'])
    parser.add_argument('driver')
    args = parser.parse_args()
    items = expanded()
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        for i, (_, source, _) in enumerate(items):
            (root / f'{i}.atto').write_bytes(source)
        if args.mode in ('jvm','native-image'):
            direct(root, args.driver, items, args.mode == 'native-image')
        else:
            cmd = ([args.driver] if args.mode == 'hybrid' else
                   ['java', '--enable-native-access=ALL-UNNAMED', '-cp', args.driver,
                    'dev.oreslang.StructExecutionSuite' if args.mode == 'truffle' else 'dev.oreslang.StructTierSuite'])
            rows = run(*cmd, args.mode, root, str(len(items)), limit=900)
            compare([(key, f'{i} {e}') for i, (key, _, e) in enumerate(items)], rows, args.mode)
    good = sum(isinstance(e, int) for k,s,e in items)
    print(args.mode, fingerprint(items), good, 'guest results,', len(items)-good, 'diagnostics')


if __name__ == '__main__':
    main()
