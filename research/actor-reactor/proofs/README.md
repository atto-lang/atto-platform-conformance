# Actor–reactor safety model

Run `z3 diamond.smt2` in this directory. Tested with Z3 4.13.3 via its
SMT-LIB API. Check the answers, since a solver exit code alone does not
distinguish a proof from a counterexample.

```sh
set -eu
actual=$(z3 diamond.smt2)
expected=$(printf '%s\n' unsat unsat sat sat sat sat sat sat sat sat sat sat sat sat)
test "$actual" = "$expected"
```

The first two answers must be **unsat**. The initial state satisfies
`inv`, and no enabled operation from any state satisfying `inv` violates
`safe`, which includes the successor invariant. Induction therefore covers
arbitrarily long finite traces. The capacity is any fixed positive integer.
Inputs and request sizes are arbitrary at each induction step.

The remaining twelve answers must be **sat**. One witness exercises all
eleven operations across branches of a reachable trace, including finishing
a claim after cancellation. Eleven negative controls then check that a
single faulty transition on a reachable prefix violates the specification.
They cover a stale join, repeat evaluation, stale epoch, leaked root on
abort, mixed read, excess credit, free claim, replay, ineffective cancellation,
premature finish and lost receipt. The concrete input and capacity used
for the witnesses apply only after the induction checks.

## Scope

One sequential writer stages an integer root, then computes `b = 2a`,
`c = 3a` and `d = b + c` in that order. Each action is atomic. Readers and
one subscriber can interleave between actions. Publication swaps an immutable
snapshot. The model checks that only publication changes public data, advances
the epoch exactly once and exposes a coherent result. Per-attempt counters
check one evaluation per node before publication. Aborting at any active
phase preserves the public snapshot, epoch and subscription.

A latest-only claim copies a strictly newer published snapshot and consumes
one credit. Epoch zero is the initial value. Skipped epochs are allowed.
There can be one outstanding delivery. Cancellation permanently fences new
claims, voids unspent credits and leaves a committed receipt available to
finish. Credit stays within capacity, and all granted credits are accounted
for as available, voided or claimed. Oversized requests are disabled.

These are safety results for the specified transition system. Atomic swaps,
immutable values, serialization of individual actions and mathematical
integers are assumptions. The checks do not establish implementation
refinement, memory ordering, machine arithmetic behavior, arbitrary graph
scheduling, fairness or eventual delivery.
