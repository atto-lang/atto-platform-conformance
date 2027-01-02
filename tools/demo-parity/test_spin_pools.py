"""Replay actual receipts and require corrupted copies to fail the benchmark gates."""
import copy
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest

from spin_pool_grid import plan, validate_inputs
from spin_pools import pool_counters, validate_load, validate_topology


FIXTURES = Path(__file__).resolve().parent / 'pool-receipts'
COUNTS = dict(control=2, shared=3, isolated=4)


class PoolEvidence(unittest.TestCase):
    def test_physical_observation(self):
        for backend in ('java', 'net', 'llvm', 'cranelift'):
            sample = json.loads((FIXTURES / (backend + '.json')).read_text())
            results = {name: dict(verified_total=count) for name, count in sample['counts'].items()}
            for fault in ('none', 'thread', 'actor_io', 'activity', 'dropped_pool',
                          'pending', 'retirement', 'drain', 'requested_count', 'rejection'):
                with self.subTest(backend=backend, fault=fault), tempfile.TemporaryDirectory() as temp:
                    r = copy.deepcopy(sample['receipt'])
                    pools = r['pools']
                    control = pools['control']
                    actor = pools['shared']
                    worker = actor['carriers'][0]
                    if fault == 'thread':
                        actor['carrier_ids'][0] = worker['id'] = control['carriers'][0]['id']
                    elif fault == 'actor_io':
                        actor['io_polls'] = worker['io_polls'] = 1
                    elif fault == 'activity':
                        worker['turns' if backend in ('llvm', 'cranelift') else 'work_items'] += 1
                    elif fault == 'dropped_pool':
                        del pools['isolated']
                    elif fault == 'pending':
                        if backend in ('llvm', 'cranelift'):
                            actor['pending_timers'] = 1
                        else:
                            r['pending']['actors'] = 1
                    elif fault == 'retirement':
                        if backend == 'java':
                            worker['retired'] = False
                        elif backend == 'net':
                            r['reactor_disposed'] = False
                        else:
                            actor['abandoned'] = 1
                    elif fault == 'drain':
                        r['drained'] = False
                    elif fault == 'requested_count':
                        r['configured']['shared'] += 1
                    elif fault == 'rejection':
                        control['rejected'] += 1
                    path = Path(temp) / 'scheduler.json'
                    path.write_text(json.dumps(r))
                    if fault == 'none':
                        self.assertEqual(validate_topology(path, COUNTS, backend, results), (r, True))
                    else:
                        with self.assertRaises(RuntimeError):
                            validate_topology(path, COUNTS, backend, results)

    def test_grid(self):
        order = plan(20261231)
        self.assertEqual(order, plan(20261231))
        self.assertEqual(len(order), 256)
        self.assertEqual(set(order), {(b, c, s, i) for b in ('java', 'net', 'llvm', 'cranelift')
                                      for c in range(2, 6) for s in range(2, 6) for i in range(2, 6)})
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'binary'
            path.write_bytes(b'')
            binary = dict(path=str(path.resolve()), sha256=hashlib.sha256(b'').hexdigest())
            builds = {b: dict(**binary, compiler_commit='a'*40, runtime_commit='b'*40)
                      for b in ('java', 'net', 'llvm', 'cranelift')}
            builds['java']['carrier_library'] = binary
            config = dict(client=binary, builds=builds, demo_commit='c'*40)
            validate_inputs(config)
            path.write_bytes(b'changed')
            with self.assertRaises(ValueError):
                validate_inputs(config)

    def test_physical_faults(self):
        for backend in ('java', 'llvm', 'cranelift', 'net'):
            sample = json.loads((FIXTURES / (backend + '.json')).read_text())
            results = {name: dict(verified_total=value) for name, value in sample['counts'].items()}
            with tempfile.TemporaryDirectory() as temp:
                path = Path(temp) / 'scheduler.json'
                def reject(fault):
                    path.write_text(json.dumps(fault))
                    with self.assertRaises(RuntimeError):
                        validate_topology(path, COUNTS, backend, results)
                r = copy.deepcopy(sample['receipt'])
                if backend != 'net':
                    pools = r['pools']
                    pools['shared']['carriers'][0]['os_thread_id'] = pools['control']['carriers'][0]['os_thread_id']
                    reject(r)
                if backend == 'java':
                    r = copy.deepcopy(sample['receipt'])
                    r['auxiliary']['native_reaper_callback']['verified_os_exit_ids'].pop()
                    reject(r)
                if backend == 'net':
                    r['actor_timer_reactors_disposed'] = False
                    reject(r)
                if backend in ('llvm', 'cranelift'):
                    r = copy.deepcopy(sample['receipt'])
                    r['pools']['shared']['carriers'][0]['timer_polls'] += 1
                    reject(r)
                r = copy.deepcopy(sample['receipt'])
                r['configured']['isolated'] = 5
                if backend in ('llvm', 'cranelift'):
                    r['pools']['isolated']['configured'] = 5
                path.write_text(json.dumps(r))
                requested = dict(COUNTS, isolated=5)
                with self.assertRaises(RuntimeError):
                    validate_topology(path, requested, backend, results)
                self.assertEqual(validate_topology(path, requested, backend, results,
                                                    require_all_started=False), (r, False))

    def test_missing_receipt(self):
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(RuntimeError):
                validate_topology(Path(temp) / 'missing', COUNTS, 'java', {})

    def test_wire_measurement(self):
        window = SimpleNamespace(clients_per_route=2, warmup_ms=1000, measured_ms=3000)
        route = dict(warmup_requests=10, measured_completed=30, drained_after_deadline=2,
                     verified_total=42, latency_samples=32, requests_per_second=10,
                     p50_ms=.4, p95_ms=.5, p99_ms=.6, p999_ms=.7)
        client = dict(clients_per_route=2, warmup_ms=1000, measurement_ms=3000,
                      shared=route, isolated=route, failures=0, retries=0)
        validate_load(client, window)
        for key in ('retries', 'measurement_ms'):
            with self.assertRaises(RuntimeError):
                validate_load({**client, key: 1}, window)
        for key, value in [('p99_ms', .3), ('p50_ms', float('nan')), ('verified_total', 40),
                           ('requests_per_second', 20), ('latency_samples', 30)]:
            with self.assertRaises(RuntimeError):
                validate_load({**client, 'shared': {**route, key: value}}, window)
        lines = ['53378', 'POOL_COUNTERS', '40', '44', '85', '85', '0', '0',
                 'POOL_ROUTE_COUNTERS_V1', '20', '22', '20', '22', '85', '85', '0', '0']
        self.assertEqual(pool_counters(lines, client)['accepted'], 85)
        for index in [2, 3, 4, 7, 9, 10, 11, 12, 13, 14, 15, 16]:
            with self.subTest(index=index), self.assertRaises(RuntimeError):
                pool_counters(lines[:index] + ['1'] + lines[index+1:], client)


if __name__ == '__main__':
    unittest.main()
