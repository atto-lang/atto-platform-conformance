"""Source-free finite specification model; not a model of an existing implementation.

Two writers, one immutable package slot, three abstract snapshot quota units.
Crash/restart is atomic with cleanup in this abstraction: no admission before
cleanup, no external storage writers, and a successful durability barrier is
assumed to satisfy its contract. Quota covers temporary compressed snapshots,
not extracted payloads or the canonical store. No liveness claim.
"""
from collections import deque
from dataclasses import dataclass, replace
from typing import NamedTuple

CAP = 3

class Writer(NamedTuple):
    reserved: int = 0
    written: int = 0
    phase: str = 'empty'  # empty, copying, matching, mismatch, verified, synced

@dataclass(frozen=True)
class State:
    writers: tuple[Writer, Writer] = (Writer(), Writer())
    slot: str = 'absent'  # absent, rename_pending, durable
    slot_verified: bool = False
    link: bool = False
    running: bool = True


def set_writer(s, i, w):
    writers = list(s.writers)
    writers[i] = w
    return replace(s, writers=tuple(writers))


def valid(s):
    return (sum(w.reserved for w in s.writers) <= CAP
            and sum(w.written for w in s.writers) <= CAP
            and all(0 <= w.written <= w.reserved <= CAP for w in s.writers)
            and all((w.phase == 'empty') == (w.reserved == 0) for w in s.writers)
            and (s.slot == 'absent') == (not s.slot_verified)
            and (not s.link or s.slot == 'durable'))


def successors(s):
    if not s.running:
        # Cleanup finishes before opening admission. A pending rename can
        # survive the crash or disappear; an acknowledged durable slot cannot.
        for slot in ('absent', 'durable') if s.slot == 'rename_pending' else (s.slot,):
            yield 'recover', State(slot=slot, slot_verified=slot != 'absent', link=s.link)
        return
    yield 'crash', replace(s, running=False)
    free = CAP - sum(w.reserved for w in s.writers)
    for i, w in enumerate(s.writers):
        if w.phase == 'empty':
            for size in range(1, free + 1):
                yield 'reserve', set_writer(s, i, Writer(size, 0, 'copying'))
        elif w.phase == 'copying':
            if w.written < w.reserved:
                yield 'copy', set_writer(s, i, w._replace(written=w.written+1))
            else:
                for result in ('matching', 'mismatch'):
                    yield result, set_writer(s, i, w._replace(phase=result))
        elif w.phase == 'matching':
            yield 'verify', set_writer(s, i, w._replace(phase='verified'))
        elif w.phase == 'verified':
            yield 'sync_file', set_writer(s, i, w._replace(phase='synced'))
        elif w.phase == 'synced' and s.slot == 'absent':
            yield 'rename', replace(set_writer(s, i, Writer()), slot='rename_pending', slot_verified=True)
        if w.phase != 'empty':
            yield 'cleanup', set_writer(s, i, Writer())
    if s.slot == 'rename_pending':
        yield 'sync_directory', replace(s, slot='durable')
    if s.slot == 'durable' and not s.link:
        yield 'install', replace(s, link=True)


def edge_ok(before, action, after):
    return (valid(before) and valid(after)
            and (before.slot != 'durable' or after.slot == 'durable')
            and (not before.link or after.link)
            and (before.running or action == 'recover')
            and (action != 'recover' or all(w == Writer() for w in after.writers))
            and (action != 'rename' or any(w.phase == 'synced' for w in before.writers)))


def explore():
    initial = State()
    seen = {initial}
    queue = deque([(initial, 0)])
    edges = depth = 0
    actions = set()
    while queue:
        s, d = queue.popleft()
        assert valid(s), s
        depth = max(depth, d)
        for action, n in successors(s):
            assert edge_ok(s, action, n), (s, action, n)
            actions.add(action)
            edges += 1
            if n not in seen:
                seen.add(n)
                queue.append((n, d + 1))
    assert {'crash', 'recover', 'rename', 'sync_directory', 'install', 'mismatch', 'reserve'} <= actions
    assert any(sum(w.reserved for w in s.writers) == CAP and all(w.reserved for w in s.writers) for s in seen)
    assert any(s.link for s in seen)
    assert any(not s.running and s.slot == 'rename_pending' for s in seen)
    return len(seen), edges, depth


def mutation_checks():
    pending = State(slot='rename_pending', slot_verified=True)
    durable = State(slot='durable', slot_verified=True)
    copying = State(writers=(Writer(2, 2, 'copying'), Writer()))
    crashed = replace(copying, running=False)
    mutations = [
        (pending, 'install', replace(pending, link=True)),
        (durable, 'recover', State()),
        (copying, 'cleanup', set_writer(copying, 0, Writer(0, 2, 'copying'))),
        (copying, 'reserve', set_writer(copying, 1, Writer(2, 0, 'copying'))),
        (crashed, 'reserve', set_writer(crashed, 1, Writer(1, 0, 'copying'))),
        (crashed, 'recover', replace(crashed, running=True)),
        (State(), 'rename', pending),
    ]
    for before, action, after in mutations:
        assert not edge_ok(before, action, after), (before, action, after)
    return len(mutations)


if __name__ == '__main__':
    states, edges, depth = explore()
    print(f'PASS: {states} reachable states, {edges} edges, max shortest-path depth {depth}')
    print(f'PASS: {mutation_checks()} invalid-transition mutations rejected')
    print('BOUNDARY: finite specification only; no filesystem or compiler execution')
