#!/usr/bin/env python3
"""Run the actual Spin pooled HTTP fixture under explicit physical-pool limits."""
import argparse
import hashlib
import http.client
import json
import math
import re
import os
from pathlib import Path
import platform
import queue
import subprocess
import threading
import time

DOMAINS = ('control', 'shared', 'isolated')
POOL_ENV = dict(zip(DOMAINS, ('ATTO_CONTROL_CARRIERS', 'ATTO_SHARED_CARRIERS',
                             'ATTO_ISOLATED_CARRIERS')))
RECEIPT_ENV = 'ATTO_SCHEDULER_RECEIPT'


def cpu_seconds(raw):
    seconds = 0.0
    for part in raw.split(':'):
        seconds = seconds * 60 + float(part)
    return seconds


def sample_process(pid):
    result = subprocess.run(['ps', '-o', 'rss=,time=,pcpu=', '-p', str(pid)],
                            text=True, capture_output=True)
    parts = result.stdout.split()
    if len(parts) != 3:
        return None
    try:
        rss, cpu, percent = int(parts[0]), cpu_seconds(parts[1]), float(parts[2])
    except ValueError:
        return None
    return {'monotonic_s': time.monotonic(), 'rss_kib': rss,
            'cpu_seconds': cpu, 'cpu_percent_sample': percent}


def stop_server(port):
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=15)
    try:
        conn.request('GET', '/__stop', headers={'Connection': 'close'})
        response = conn.getresponse()
        body = response.read()
        if (response.status, body) != (200, b'stop'):
            raise RuntimeError(f'invalid graceful shutdown receipt: {response.status}, {body!r}')
    finally:
        conn.close()


def pool_counters(lines, results):
    marker = 'POOL_ROUTE_COUNTERS_V1'
    if lines.count(marker) != 1:
        raise RuntimeError('missing or duplicated route-counter marker')
    offset = lines.index(marker) + 1
    try:
        values = [int(line) for line in lines[offset:offset + 8]]
    except ValueError as exc:
        raise RuntimeError('invalid pool counter receipt') from exc
    if len(values) != 8 or any(value < 0 for value in values):
        raise RuntimeError('malformed pool counters')
    names = ('shared_created', 'shared_reused', 'isolated_created', 'isolated_reused',
             'accepted', 'completed', 'rejected', 'active')
    counters = dict(zip(names, values))
    for mode in ('shared', 'isolated'):
        created, reused = counters[mode + '_created'], counters[mode + '_reused']
        verified = results[mode]['verified_total']
        if not (1 <= created <= min(100, verified)) or created + reused != verified:
            raise RuntimeError(f'{mode} actor receipt disagrees with wire oracle: {counters}, {verified}')
    expected = 1 + results['shared']['verified_total'] + results['isolated']['verified_total']
    if (counters['accepted'], counters['completed'], counters['rejected'], counters['active']) != (expected, expected, 0, 0):
        raise RuntimeError(f'guest did not retire all admitted requests: {counters}, expected {expected}')
    check(offset == 9 and len(lines) == 17 and lines[1] == 'POOL_COUNTERS',
          'missing or surplus pooled guest output')
    check(tuple(map(int, lines[2:8])) == (
        counters['shared_created'] + counters['isolated_created'],
        counters['shared_reused'] + counters['isolated_reused'], expected, expected, 0, 0),
        'aggregate and route counts disagree')
    return counters


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def nonnegative(value):
    return type(value) is int and value >= 0


def validate_net_receipt(receipt, started):
    """Only accept NativeAOT runs with physical runtime and timer retirement."""
    check(receipt.get('carrier_id_kind') == 'managed_thread_id', 'invalid .NET carrier identity kind')
    check(nonnegative(receipt.get('untrusted_started')) and receipt['untrusted_started'] == 0,
          'unexpected untrusted work in trusted Spin workload')
    startup = receipt.get('startup_started')
    check(isinstance(startup, dict) and set(startup) == set(DOMAINS) and
          all(nonnegative(startup[name]) and startup[name] <= started[name] for name in DOMAINS),
          'invalid .NET startup carrier evidence')
    pending = receipt.get('pending')
    required_pending = {'actors', 'reactor_watches_and_timers'}
    required_pending.add('actor_timer_watches_and_timers')
    check(isinstance(pending, dict) and required_pending <= pending.keys() and
          all(nonnegative(count) and count == 0 for count in pending.values()),
          'pending .NET actor or reactor registrations')
    check(all(receipt.get(key) is True for key in (
        'detailed_metrics_captured', 'completed', 'runtime_disposed', 'reactor_disposed',
        'actor_timer_reactors_disposed')), 'incomplete .NET guest or reactor retirement')
    check(all(key in receipt and receipt[key] is None for key in (
        'reactor_failure', 'retirement_failure')), '.NET reactor or runtime retirement reported failure')
    untrusted = receipt.get('untrusted_pool')
    check(nonnegative(receipt.get('untrusted_configured')) and receipt['untrusted_configured'] > 0 and
          isinstance(untrusted, dict) and untrusted.get('carrier_ids') == [] and
          untrusted.get('carriers') == [] and 'owned_timer_reactor' in untrusted and
          untrusted['owned_timer_reactor'] is None and
          all(nonnegative(untrusted.get(key)) and untrusted[key] == 0 for key in (
              'work_items', 'host_work_items', 'actor_work_items', 'http_actor_wake_segments',
              'io_polls', 'running', 'queued', 'faulted', 'rejected', 'steals', 'peak_running')),
          'unexpected untrusted carrier activity or retirement evidence')


def validate_net_pool(pool, name):
    """HTTP wake and polling ownership are separate physical observations."""
    control = name == 'control'
    wake_key = 'http_actor_wake_segments'
    check('actor_wake_segments' not in pool and all(nonnegative(pool.get(key)) for key in (
        'faulted', 'queued', 'running', 'work_items', 'host_work_items', 'actor_work_items',
        'io_polls', wake_key, 'rejected', 'steals')), f'{name} invalid .NET diagnostic counters')
    check(pool['faulted'] == pool['queued'] == pool['running'] == 0 and
          pool['host_work_items' if control else 'actor_work_items'] == pool['work_items'] and
          pool['actor_work_items' if control else 'host_work_items'] == 0 and
          (pool[wake_key] == 0 if control else pool[wake_key] > 0), f'{name} invalid .NET dispatch or HTTP wakes')
    if control:
        check(pool['io_polls'] > 0, 'control transport reactor was not polled')
    check('owned_timer_reactor' in pool, f'{name} missing owned timer reactor evidence')
    timer = pool['owned_timer_reactor']
    if control:
        check(timer is None, 'control cannot own an actor timer reactor')
    elif timer is None:
        check(pool['io_polls'] == 0, f'{name} polled without an owned timer reactor')
    else:
        check(isinstance(timer, dict) and timer.get('disposed') is True and
              nonnegative(timer.get('pending')) and timer['pending'] == 0 and
              'failure' in timer and timer['failure'] is None,
              f'{name} actor timer reactor failed or did not physically retire')


def validate_java(receipt, counts, results, require_all_started):
    check(receipt['topology'] == 'split-root-control-shared-coarse-isolated' and
          receipt['carrier_id_kind'] == 'jvm_platform_thread_id', 'incorrect Java topology')
    expected = dict(root=1, untrusted=2, **counts)
    limits = receipt['configured']
    actual = receipt['started']
    check(limits == expected and set(actual) == set(receipt['pools']) == set(limits) and
          all(nonnegative(x) for x in limits.values()), 'Java pool configuration mismatch')
    check(all(nonnegative(actual[k]) and actual[k] <= limits[k] and
              (actual[k] == 0) == (k == 'untrusted') for k in limits), 'incorrect active pool counts')
    full = all(actual[k] == limits[k] for k in DOMAINS)
    check(full or not require_all_started, 'not all requested Java workers started')
    check(receipt['drained'] is True and receipt['reactor_failed'] is False,
          'Java runtime did not retire cleanly')
    pending = receipt['pending']
    check({'actors', 'reactor_watches', 'reactor_timers', 'reactor_commands',
           'reactor_instances'} <= pending.keys() and
          all(nonnegative(x) and x == 0 for x in pending.values()), 'residual Java work')
    threads = set()
    ids = {receipt['caller_thread_id']}
    check(all(nonnegative(t) and t > 0 for t in ids), 'missing Java caller')
    events = ('work_items', 'io_polls', 'data_segments', 'continuation_segments', 'resume_segments')
    for name, pool in receipt['pools'].items():
        workers = pool['carriers']
        own = {w['id'] for w in workers}
        check(len(own) == len(workers) == len(pool['carrier_ids']) == actual[name] and
              all(nonnegative(x) and x > 0 for x in own) and own == set(pool['carrier_ids']) and
              ids.isdisjoint(own), f'{name} missing or overlapping Java carrier identities')
        ids.update(own)
        os_ids = {w['os_thread_id'] for w in workers}
        check(len(os_ids) == len(own) and threads.isdisjoint(os_ids) and
              all(nonnegative(t) and t > 0 for t in os_ids), f'{name} invalid Java OS identities')
        threads.update(os_ids)
        check(all(w['retired'] is True and w['work_items'] > 0 for w in workers),
              f'{name} unretired or inactive Java worker')
        for key in events:
            check(nonnegative(pool[key]) and all(nonnegative(w[key]) for w in workers) and
                  sum(w[key] for w in workers) == pool[key], f'{name} invalid Java {key}')
        check(all(nonnegative(pool[k]) for k in ('accepted', 'rejected', 'withdrawn', 'peak_running')) and
              all(nonnegative(pool[k]) and pool[k] == 0 for k in
                  ('queued', 'abandoned', 'running', 'faulted')) and
              pool['accepted'] == pool['work_items'] + pool['withdrawn'] and pool['rejected'] == 0 and
              int(bool(workers)) <= pool['peak_running'] <= len(workers),
              f'{name} incomplete Java retirement')
        check((pool['io_polls'] > 0) == (name == 'control'), f'{name} Java reactor affinity')
        if name in ('shared', 'isolated'):
            check(pool['data_segments'] == results[name]['verified_total'] and
                  pool['continuation_segments'] >= pool['resume_segments'] and
                  pool['resume_segments'] == 2 * results[name]['verified_total'],
                  f'{name} missing Java actor or continuation work')
        else:
            check(pool['data_segments'] == pool['continuation_segments'] == pool['resume_segments'] == 0,
                  f'{name} unexpected Java actor work')
    aux = receipt['auxiliary']
    monitor = aux['watchdog_thread_id']
    check(nonnegative(monitor) and monitor > 0 and monitor not in ids, 'invalid watchdog identity')
    ids.add(monitor)
    for role in ('physical_stop_virtual', 'actor_scheduler_close_virtual'):
        record = aux[role]
        observed = record['observed_ids']
        retired = record['exited_wrapper_ids']
        count = record['observed_count']
        limit = record['sample_limit']
        check(nonnegative(count) and nonnegative(limit) and limit > 0 and
              nonnegative(record['exited_wrapper_count']) and record['exited_wrapper_count'] == count and
              len(observed) == min(count, limit) and record['sample_truncated'] is (count > limit) and
              all(nonnegative(x) and x > 0 for x in observed) and sorted(observed) == sorted(retired)
              and len(set(observed)) == len(observed), f'{role} missing auxiliary exit')
        check(ids.isdisjoint(observed), f'{role} overlapping virtual and platform workers')
        ids.update(observed)
    reapers = aux['native_reaper_callback']
    observed = reapers['observed_ids']
    pairs = reapers['observations']
    check(not reapers['unproved_ids'] and len(set(observed)) == len(observed) and
          set(observed).isdisjoint(ids) and all(nonnegative(x) and x > 0 for x in observed) and
          sorted(observed) == sorted(reapers['verified_os_exit_ids']) ==
          sorted(r['id'] for r in pairs) and
          all(nonnegative(r['os_thread_id']) and r['os_thread_id'] > 0 for r in pairs),
          'unverified native carrier reaper exit')
    return receipt, full


def validate_load(client, args):
    check(all(nonnegative(client[k]) and client[k] == v for k, v in (
        ('clients_per_route', args.clients_per_route), ('warmup_ms', args.warmup_ms),
        ('measurement_ms', args.measured_ms), ('failures', 0), ('retries', 0))),
        'client limits, failures or retries differ from requested load')
    for name in ('shared', 'isolated'):
        row = client[name]
        done = row['measured_completed']
        check(all(nonnegative(row[k]) for k in ('measured_completed', 'warmup_requests',
              'drained_after_deadline', 'verified_total', 'latency_samples')) and done > 0 and
              row['drained_after_deadline'] <= args.clients_per_route and
              row['latency_samples'] == done + row['drained_after_deadline'] and
              row['verified_total'] == row['warmup_requests'] + row['latency_samples'],
              f'inconsistent {name} counts')
        metrics = [row[k] for k in ('p50_ms', 'p95_ms', 'p99_ms', 'p999_ms')]
        rate = row['requests_per_second']
        check(all(type(v) in (int, float) and math.isfinite(v) and v >= 0
                  for v in [rate, *metrics]) and metrics == sorted(metrics) and
              abs(rate - done * 1000 / args.measured_ms) < .001, f'invalid {name} timing')


def validate_topology(path, counts, backend, results, *, require_all_started=True):
    if not path.is_file():
        raise RuntimeError('missing actual scheduler pool topology receipt')
    try:
        receipt = json.loads(path.read_text())
        if backend == 'java':
            return validate_java(receipt, counts, results, require_all_started)
        check(receipt.get('configured') == counts, f'physical caps mismatch: {receipt.get("configured")} vs {counts}')
        started = receipt.get('started')
        check(isinstance(started, dict) and set(started) == set(DOMAINS),
              f'missing actual started carrier counts: {started}')
        check(all(type(started[name]) is int and 1 <= started[name] <= counts[name] for name in DOMAINS),
              f'physical started counts outside admitted limits: {started}')
        check(receipt.get('drained') is True, 'runtime did not report drained domains')
        check(isinstance(receipt.get('pools'), dict) and all(name in receipt['pools'] for name in DOMAINS),
              'missing physical per-domain evidence')
        fully_started = started == counts
        check((fully_started or not require_all_started) and
              receipt['topology'] == 'split-control-shared-coarse-isolated', 'incomplete split topology')
        if backend == 'net':
            validate_net_receipt(receipt, started)
        ids, threads = set(), set()
        for index, name in enumerate(DOMAINS, 1):
            p = receipt['pools'][name]
            workers = p['carriers']
            local = {w['id'] for w in workers}
            check(all(type(worker_id) is int and worker_id > 0 for worker_id in local) and
                  len(local) == len(workers) == started[name] and len(p['carrier_ids']) == len(local) and local == set(p['carrier_ids'])
                  and ids.isdisjoint(local), f'{name} missing or overlapping carriers')
            ids.update(local)
            key = 'work_items' if backend == 'net' else 'turns'
            check(all(nonnegative(w[key]) and w[key] > 0 for w in workers) and
                  nonnegative(p[key]) and sum(w[key] for w in workers) == p[key] and
                  nonnegative(p['peak_running']) and 0 < p['peak_running'] <= started[name],
                  f'{name} worker activity mismatch')
            check(nonnegative(p['rejected']) and p['rejected'] == 0,
                  f'{name} scheduler rejection')
            control = name == 'control'
            check(all(nonnegative(w['io_polls']) for w in workers) and nonnegative(p['io_polls']) and
                  sum(w['io_polls'] for w in workers) == p['io_polls'], f'{name} reactor poll counter mismatch')
            if backend == 'net':
                validate_net_pool(p, name)
                check(control or p['actor_work_items'] >= results[name]['verified_total'],
                      f'{name} missing actor execution')
            else:
                check((p['io_polls'] > 0) == control, f'{name} unexpected reactor activity')
                physical = {w['os_thread_id'] for w in workers}
                check(len(physical) == started[name] and threads.isdisjoint(physical)
                      and all(nonnegative(t) and t > 0 for t in physical), f'{name} overlapping OS threads')
                threads.update(physical)
                check(all(nonnegative(p[k]) and all(nonnegative(w[k]) for w in workers)
                          and sum(w[k] for w in workers) == p[k] for k in
                          ('wake_turns', 'data_turns', 'control_turns', 'timer_polls', 'io_parks')) and
                      p['domain'] == index and p['started'] == started[name] and
                      p['configured'] == counts[name] and
                      p['accepted'] == p['completed'] == p['turns'] ==
                      p['data_turns'] + p['control_turns'] + p['wake_turns']
                      and p['abandoned'] == p['pending_io'] == p['pending_timers'] == 0
                      and p['wake_turns'] > 0 and (control or p['wake_turns'] == 2 * p['data_turns'])
                      and p['data_turns'] ==
                      (1 if control else results[name]['verified_total']), f'{name} invalid retirement')
        return receipt, fully_started
    except (KeyError, TypeError, ValueError, AttributeError, OverflowError) as exc:
        raise RuntimeError(f'malformed scheduler pool topology receipt: {exc}') from exc


def run(args):
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=False)
    binary = args.binary.resolve(strict=True)
    client = args.client.resolve(strict=True)
    counts = dict(zip(DOMAINS, (args.control, args.shared, args.isolated)))
    environment = os.environ.copy()
    for key in (*POOL_ENV.values(), RECEIPT_ENV, 'ATTO_ROOT_CARRIERS'):
        environment.pop(key, None)
    receipt_path = out / 'scheduler.json'
    environment.update({POOL_ENV[name]: str(value) for name, value in counts.items()})
    environment[RECEIPT_ENV] = str(receipt_path)
    command = [str(binary)]
    if args.backend == 'java':
        command += ['-Dores.thread.native.path=' + str(args.carrier_library.resolve(strict=True)),
                    '--allow-net=127.0.0.1:0']
    else:
        if args.backend in ('llvm', 'cranelift'):
            command += ['0', '512', str(args.control)]
        command += ['--allow-net-listen=127.0.0.1:0']
    fifo, lines = queue.Queue(), []
    samples = []
    stop_sampling = threading.Event()
    process = None
    sampler = reader = None
    startup = time.monotonic()
    with (out / 'stderr.log').open('w') as stderr:
        try:
            process = subprocess.Popen(command, env=environment, stdout=subprocess.PIPE,
                                       stderr=stderr, text=True, bufsize=1)
            def read_stdout():
                for line in process.stdout:
                    value = line.strip()
                    lines.append(value)
                    fifo.put(value)
                fifo.put(None)
            reader = threading.Thread(target=read_stdout, daemon=True)
            reader.start()
            announcement = fifo.get(timeout=30)
            if announcement is None or not announcement.isdecimal() or not 1 <= int(announcement) <= 65535:
                raise RuntimeError(f'invalid listener announcement: {announcement!r}')
            port = int(announcement)
            startup_s = time.monotonic() - startup
            (out/"load-start").write_text(str(time.monotonic()))
            def collect_samples():
                while not stop_sampling.is_set():
                    sample = sample_process(process.pid)
                    if sample is not None:
                        samples.append(sample)
                    stop_sampling.wait(.25)
            sampler = threading.Thread(target=collect_samples, daemon=True)
            sampler.start()
            load = subprocess.run([str(client), str(port), str(args.clients_per_route),
                                   str(args.warmup_ms), str(args.measured_ms)],
                                  capture_output=True, text=True,
                                  timeout=(args.warmup_ms + args.measured_ms) / 1000 + 35)
            (out / 'client.stdout').write_text(load.stdout)
            (out / 'client.stderr').write_text(load.stderr)
            if load.returncode or load.stderr.strip():
                raise RuntimeError(f'load client failed {load.returncode}: {load.stderr}')
            results = json.loads(load.stdout)
            validate_load(results, args)
            stop_sampling.set()
            sampler.join(timeout=2)
            stop_server(port)
            process.wait(timeout=20)
            reader.join(timeout=2)
            check(not reader.is_alive() and not sampler.is_alive(), 'unfinished benchmark monitors')
            if process.returncode:
                raise RuntimeError(f'guest failed during retirement: {process.returncode}')
            stderr.flush()
            if (out / 'stderr.log').read_text().strip():
                raise RuntimeError('unexpected guest stderr, see trial receipt')
            counters = pool_counters(lines, results)
            topology, fully_started = validate_topology(
                receipt_path, counts, args.backend, results,
                require_all_started=not args.allow_lazy)
            done = sum(results[k]['measured_completed'] for k in ('shared', 'isolated'))
            rate = 1000 * done / args.measured_ms
            start = float((out / 'load-start').read_text()) + args.warmup_ms / 1000
            observed = [s for s in samples if start < s['monotonic_s'] < start + args.measured_ms / 1000]
            cores = None
            if len(observed) >= 2:
                a, b = observed[0], observed[-1]
                cores = (b['cpu_seconds'] - a['cpu_seconds']) / (b['monotonic_s'] - a['monotonic_s'])
            summary = {'backend': args.backend, 'compiler_commit': args.compiler_commit,
                       'runtime_commit': args.runtime_commit, 'demo_commit': args.demo_commit,
                       'binary_sha256': hashlib.sha256(binary.read_bytes()).hexdigest(),
                       'client_sha256': hashlib.sha256(client.read_bytes()).hexdigest(),
                       'mode': topology['topology'], 'measured_cpu_cores': cores,
                       'cpu_us_per_response': cores * 1e6 / rate if cores is not None else None,
                       'configured': counts, 'all_caps_started': fully_started,
                       'scheduler_receipt': topology, 'command': command,
                       'platform': platform.platform(), 'host_cpu_count': os.cpu_count(),
                       'startup_s': startup_s, 'aggregate_requests_per_second': rate,
                       'client': results, 'guest': counters, 'guest_exit': process.returncode,
                       'peak_rss_kib_sampled': max((s['rss_kib'] for s in samples), default=None),
                       'sampled_cpu_seconds': samples[-1]['cpu_seconds'] - samples[0]['cpu_seconds'] if len(samples) >= 2 else None,
                       'status': 'PASS' if fully_started else 'PARTIAL'}
            if args.backend == 'java':
                summary['carrier_library_sha256'] = hashlib.sha256(args.carrier_library.read_bytes()).hexdigest()
            (out / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n')
            return summary
        finally:
            stop_sampling.set()
            if sampler is not None:
                sampler.join(timeout=2)
            if process is not None and process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait()
            if reader is not None:
                reader.join(timeout=2)
            (out / 'guest.stdout').write_text('\n'.join(lines) + '\n')
            (out / 'resources.json').write_text(json.dumps(samples, indent=2) + '\n')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--backend', choices=('java', 'llvm', 'cranelift', 'net'), required=True)
    p.add_argument('--binary', type=Path, required=True)
    p.add_argument('--client', type=Path, required=True)
    p.add_argument('--compiler-commit', required=True)
    p.add_argument('--runtime-commit', required=True)
    p.add_argument('--demo-commit', required=True)
    for domain in DOMAINS:
        p.add_argument('--' + domain, type=int, choices=range(2, 6), required=True)
    p.add_argument('--clients-per-route', type=int, default=16)
    p.add_argument('--warmup-ms', type=int, default=1000)
    p.add_argument('--measured-ms', type=int, default=2000)
    p.add_argument('--carrier-library', type=Path, help='Java native carrier shared library')
    p.add_argument('--allow-lazy', action='store_true',
                   help='preserve partial observations when fewer workers started than requested')
    p.add_argument('--out', type=Path, required=True)
    args = p.parse_args()
    if (args.backend == 'java') != (args.carrier_library is not None):
        p.error('--carrier-library is required for Java only')
    if any(not re.fullmatch('[a-f0-9]{40}', commit) for commit in
           (args.compiler_commit, args.runtime_commit, args.demo_commit)):
        p.error('supply full Git revisions')
    if not 1 <= args.clients_per_route <= 256 or args.warmup_ms < 0 or args.measured_ms < 1:
        p.error('invalid client count or measurement window')
    print(json.dumps(run(args), indent=2))


if __name__ == '__main__':
    main()
