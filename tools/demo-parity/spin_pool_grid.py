#!/usr/bin/env python3
"""Interleave 64 physical configurations of each of four prebuilt Spin guests."""
import argparse
import hashlib
from itertools import product
import json
from pathlib import Path
import random
import re
import subprocess
import sys

from spin_pools import DOMAINS

HERE = Path(__file__).resolve().parent
BACKENDS = ('java', 'net', 'llvm', 'cranelift')


def plan(seed):
    order = list(product(BACKENDS, *[range(2, 6) for _ in DOMAINS]))
    random.Random(seed).shuffle(order)
    return order


def validate_inputs(config):
    if set(config['builds']) != set(BACKENDS):
        raise ValueError('supply all four backend records')
    revisions = [config['demo_commit']]
    for name in BACKENDS:
        build = config['builds'][name]
        revisions.extend([build['compiler_commit'], build['runtime_commit']])
        if ('carrier_library' in build) != (name == 'java'):
            raise ValueError('only Java requires a carrier library')
    if any(not re.fullmatch('[0-9a-f]{40}', rev) for rev in revisions):
        raise ValueError('expected full Git revisions')
    for item in (config['client'], *config['builds'].values(),
                 config['builds']['java']['carrier_library']):
        path = Path(item['path'])
        if not path.is_absolute() or hashlib.sha256(path.read_bytes()).hexdigest() != item['sha256']:
            raise ValueError(f'unpinned input or digest mismatch for {path}')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('inputs', type=Path)
    parser.add_argument('out', type=Path)
    parser.add_argument('--seed', type=int, default=20261231)
    parser.add_argument('--warmup-ms', type=int, default=1000)
    parser.add_argument('--measured-ms', type=int, default=2000)
    args = parser.parse_args()
    if args.warmup_ms < 0 or args.measured_ms < 1:
        parser.error('invalid measurement window')
    config = json.loads(args.inputs.read_text())
    validate_inputs(config)
    order = plan(args.seed)
    args.out.mkdir(parents=True, exist_ok=False)
    manifest = dict(inputs=config, seed=args.seed, plan=order,
                    warmup_ms=args.warmup_ms, measured_ms=args.measured_ms)
    (args.out / 'plan.json').write_text(json.dumps(manifest, indent=2) + '\n')
    complete = True
    for backend, control, shared, isolated in order:
        name = f'{backend}-{control}{shared}{isolated}'
        directory = args.out / name
        build = config['builds'][backend]
        command = [sys.executable, '-B', str(HERE / 'spin_pools.py'),
                   '--backend', backend, '--binary', build['path'],
                   '--client', config['client']['path'], '--out', str(directory),
                   '--compiler-commit', build['compiler_commit'],
                   '--runtime-commit', build['runtime_commit'],
                   '--demo-commit', config['demo_commit'], '--allow-lazy',
                   '--control', str(control), '--shared', str(shared), '--isolated', str(isolated),
                   '--warmup-ms', str(args.warmup_ms), '--measured-ms', str(args.measured_ms)]
        if backend == 'java':
            command += ['--carrier-library', build['carrier_library']['path']]
        with (args.out / (name + '.stderr')).open('w') as log:
            trial = subprocess.run(command, stderr=log, stdout=subprocess.DEVNULL)
        entry = dict(name=name, status='FAILED', exit_code=trial.returncode)
        if trial.returncode == 0:
            summary = json.loads((directory / 'summary.json').read_text())
            if (summary['binary_sha256'] != build['sha256'] or
                    summary['client_sha256'] != config['client']['sha256'] or
                    (backend == 'java' and
                     summary['carrier_library_sha256'] != build['carrier_library']['sha256'])):
                raise RuntimeError(f'{name} inputs changed during sweep')
            entry.update(status=summary['status'], rps=summary['aggregate_requests_per_second'])
        complete &= entry['status'] == 'PASS'
        with (args.out / 'results.jsonl').open('a') as results:
            print(json.dumps(entry), file=results)
        print(json.dumps(entry), flush=True)
    return 0 if complete else 1


if __name__ == '__main__':
    sys.exit(main())
