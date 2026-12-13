"""Independent executable specification, not production Rust or Atto code.

Three writers, two package slots, two quota units. A crash may lose each
unsynced directory rename independently. Recovery cleans one staging entry at
a time, and admission stays closed until all entries are gone. A durable slot
and a completed install survive crashes by assumption. No fsync implementation,
filesystem fault injection, scheduling fairness, or arbitrary-size proof.
"""
from collections import deque, Counter
from dataclasses import dataclass, replace
from itertools import product
from typing import NamedTuple

N, S, CAP = 3, 2, 2
class W(NamedTuple):
    slot: int = -1
    phase: str = 'empty'
    quota: int = 0
    written: int = 0

EMPTY = W()
class A(NamedTuple):
    op: str
    i: int = -1
    arg: int = -1

@dataclass(frozen=True)
class State:
    writers: tuple = (EMPTY,) * N
    slots: tuple = ('absent',) * S
    installed: tuple = (False,) * S
    running: bool = True

INIT = State()

def put(xs, i, x):
    return xs[:i] + (x,) + xs[i+1:]

def valid(s):
    return (len(s.writers) == N and len(s.slots) == S and len(s.installed) == S
        and sum(w.quota for w in s.writers) <= CAP
        and all(w == EMPTY or (0 <= w.slot < S and 1 <= w.quota <= CAP
            and 0 <= w.written <= w.quota and w.phase in ('copy','bad','good','verified','synced')
            and (w.phase == 'copy' or w.written == w.quota)) for w in s.writers)
        and all(v in ('absent','pending','durable') for v in s.slots)
        and all(not x or s.slots[i] == 'durable' for i,x in enumerate(s.installed))
        and (s.running or 'pending' not in s.slots))

def successors(s):
    if not s.running:
        for i,w in enumerate(s.writers):
            if w != EMPTY:
                yield A('recover_clean',i), replace(s,writers=put(s.writers,i,EMPTY))
        if all(w == EMPTY for w in s.writers):
            yield A('reopen'),replace(s,running=True)
        return
    pending = [i for i,v in enumerate(s.slots) if v == 'pending']
    for choices in product((0,1), repeat=len(pending)):
        slots = list(s.slots)
        mask = 0
        for i,c in zip(pending,choices):
            slots[i] = 'durable' if c else 'absent'
            mask |= c << i
        yield A('crash',arg=mask),replace(s,slots=tuple(slots),running=False)
    free = CAP - sum(w.quota for w in s.writers)
    for i,w in enumerate(s.writers):
        def wr(op,new,arg=-1):
            return A(op,i,arg),replace(s,writers=put(s.writers,i,new))
        if w == EMPTY:
            for k in range(S):
                for q in range(1,free+1):
                    yield wr('reserve',W(k,'copy',q,0),k*CAP+q-1)
            continue
        yield wr('discard',EMPTY)
        if w.phase == 'copy':
            if w.written < w.quota:
                yield wr('copy',w._replace(written=w.written+1))
            else:
                for p in ('good','bad'):
                    yield wr(p,w._replace(phase=p))
        elif w.phase == 'good':
            yield wr('verify',w._replace(phase='verified'))
        elif w.phase == 'verified':
            yield wr('sync',w._replace(phase='synced'))
        elif w.phase == 'synced' and s.slots[w.slot] == 'absent':
            yield A('publish',i),replace(s,writers=put(s.writers,i,EMPTY),slots=put(s.slots,w.slot,'pending'))
    for i,v in enumerate(s.slots):
        if v == 'pending':
            yield A('dirsync',i),replace(s,slots=put(s.slots,i,'durable'))
        if v == 'durable' and not s.installed[i]:
            yield A('install',i),replace(s,installed=put(s.installed,i,True))

# Independently expressed relational contract. Does not invoke successors,
# put(), or replace() and checks all unchanged components explicitly.
def edge_ok(b,a,n):
    if not valid(b) or not valid(n): return False
    op,i,arg=a
    wd={k for k in range(N) if b.writers[k]!=n.writers[k]}
    sd={k for k in range(S) if b.slots[k]!=n.slots[k]}
    ld={k for k in range(S) if b.installed[k]!=n.installed[k]}
    if any(b.slots[k]=='durable' and n.slots[k]!='durable' for k in range(S)): return False
    if op == 'crash':
        return (b.running and not n.running and not wd and not ld and i==-1
            and 0<=arg<2**S and all((b.slots[k]=='pending' and n.slots[k]==('durable' if arg & (1<<k) else 'absent'))
              or (b.slots[k]!='pending' and b.slots[k]==n.slots[k] and not arg & (1<<k)) for k in range(S)))
    if op == 'reopen':
        return not b.running and n.running and not wd and not sd and not ld and all(w==EMPTY for w in b.writers) and i==arg==-1
    if b.running != n.running: return False
    if op == 'recover_clean':
        return not b.running and 0<=i<N and arg==-1 and wd=={i} and n.writers[i]==EMPTY and not sd and not ld
    if not b.running: return False
    if op in ('dirsync','install'):
        if not 0<=i<S or arg!=-1 or wd: return False
        if op=='dirsync': return not ld and sd=={i} and b.slots[i]=='pending' and n.slots[i]=='durable'
        return not sd and ld=={i} and b.slots[i]=='durable' and not b.installed[i] and n.installed[i]
    if not 0<=i<N or wd!={i} or ld: return False
    w,v=b.writers[i],n.writers[i]
    if op=='publish':
        return arg==-1 and w.phase=='synced' and v==EMPTY and sd=={w.slot} and b.slots[w.slot]=='absent' and n.slots[w.slot]=='pending'
    if sd: return False
    if op=='reserve':
        return w==EMPTY and 0<=arg<S*CAP and v==W(arg//CAP,'copy',arg%CAP+1,0)
    if arg!=-1 or w==EMPTY: return False
    if op=='discard': return v==EMPTY
    if op=='copy': return w.phase=='copy' and w.written<w.quota and v==W(w.slot,'copy',w.quota,w.written+1)
    required={'good':'copy','bad':'copy','verify':'good','sync':'verified'}
    target={'good':'good','bad':'bad','verify':'verified','sync':'synced'}
    return op in required and w.phase==required[op] and w.written==w.quota and v==W(w.slot,target[op],w.quota,w.written)

def explore():
    seen={INIT}; queue=deque([(INIT,0)]); edges=0; maxdepth=0; ops=Counter(); partial=False; dual=False
    while queue:
        s,d=queue.popleft(); assert valid(s); maxdepth=max(maxdepth,d)
        partial |= not s.running and 0<sum(w!=EMPTY for w in s.writers)<N
        dual |= s.slots==('pending','pending')
        for a,n in successors(s):
            assert edge_ok(s,a,n),(s,a,n)
            ops[a.op]+=1; edges+=1
            if n not in seen: seen.add(n); queue.append((n,d+1))
    assert partial and dual and any(all(s.installed) for s in seen)
    return seen, edges, maxdepth,ops

def mutations():
    # Each intentionally forged transition represents a distinct fault.
    b=State(writers=(W(0,'synced',1,1),W(1,'good',1,1),EMPTY))
    pending=State(slots=('pending','pending'))
    stopped=replace(b,running=False)
    durable=State(slots=('durable','absent'),installed=(True,False))
    cases=[
        (b,A('publish',0),replace(b,writers=(EMPTY,b.writers[1],EMPTY),slots=('absent','pending'))),
        (b,A('publish',1),replace(b,writers=(b.writers[0],EMPTY,EMPTY),slots=('absent','pending'))),
        (b,A('discard',0),replace(b,writers=(EMPTY,EMPTY,EMPTY))),
        (b,A('reserve',2,0),replace(b,writers=(b.writers[0],b.writers[1],W(0,'copy',1,0)))),
        (pending,A('install',0),replace(pending,installed=(True,False))),
        (pending,A('crash',arg=1),replace(pending,slots=('absent','durable'),running=False)),
        (stopped,A('reopen'),replace(stopped,running=True)),
        (stopped,A('recover_clean',0),replace(stopped,writers=(EMPTY,EMPTY,EMPTY))),
        (durable,A('crash',arg=0),State(running=False)),
        (INIT,A('unknown'),INIT),
        (b,A('sync',1),replace(b,writers=(b.writers[0],W(1,'synced',1,1),EMPTY))),
        (b,A('copy',0),b),
    ]
    for x in cases: assert not edge_ok(*x),x
    return len(cases)

if __name__=='__main__':
    seen,edges,depth,ops=explore()
    print(f'PASS: {len(seen)} reachable states, {edges} transitions, max shortest-path depth {depth}; {len(ops)} action classes')
    print(f'PASS: {mutations()} forged transitions rejected')
    print('BOUNDARY: finite specification only; no production or compiler execution')
