# Serial mailbox wake and physical retirement

Run `formal/mailbox-retirement/check.sh` with Z3 on PATH. The runner compares
every answer and rejects solver errors, unknown results and omitted checks.

## Model

The unit of capacity is one homogeneous reservation. Reserve before publish.
A failed enqueue rolls back. Publication and the decision to post a wake share
one linearization point. A parking worker can finish parking only if its
phase still says Parking. A producer that sees Parking takes it to Runnable.
A Polling owner, live receive, outstanding callback or drain owns responsibility
for inspecting any successors. A late producer or scheduler CAS with a stale
expected phase has no effect.

A successful completion enters Draining. Cancellation settles the logical
outcome but retains the physical charge through callback return and observer
drain. Only retirement returns a charge. A worker can park only after a fresh
empty check. The integer model has no implementation-specific wraparound.

## Results and assumptions

The first four queries search for counterexamples to initialization,
admission, preservation and quiescence. They must all be unsatisfiable.
Two concrete satisfiable witnesses cover the producer/park window and a
cancelled callback with a queued successor. Six more require counterexamples
to faulty notification, stale parking, overbooking, early refund, duplicate
settlement and duplicate refund.

The phase numbers double as weights. With admission stopped, every non-stutter
step strictly decreases `11 * reserved + 7 * queued + phase`. The publication
step can create a wake costing at most three and a queued turn costing seven.
Polling can spend at most four phase units starting a turn. The minimum rank is
zero. With eventual service of enabled transitions, resolution or rollback of
each reservation, eventual callback return and successful cleanup, a finite
load drains. A callback that never returns keeps its debt and blocks progress.

This is an inductive aggregate accounting proof under atomic transitions.
Per-identity uniqueness, concurrent memory ordering, scheduling fairness,
heterogeneous byte charges and refinement of a particular backend require
separate evidence. The Rust park handshake interleaving and Loom tests
exercise the publication race independently.
