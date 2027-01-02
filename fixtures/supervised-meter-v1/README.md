# Supervised meter

The 64-turn serial meter starts at 1,000. The independent oracle computes
each cumulative reading, including the eight zero-delta reports. A pulse
replaces the 32nd input with 99. Every subsequent reading must increase by
86 compared to its original value. The two final readings are 2,997 and 3,083.

Run `sh fixtures/supervised-meter-v1/check.sh /absolute/path/to/adapter`
for byte-level agreement. A backend adapter must compile the supplied source
and run the guest. The output check cannot establish compilation by itself.

## Worker failure experiment

Run `node fixtures/supervised-meter-v1/verify-worker-replay.mjs /path/to/atto-runtime.wasm`
on Linux with Node 24. The test uses the production supervised Worker adapter
and a test-only SQLite receipt sink in a fresh temporary directory.

The supervisor kills a separate process after committing output 32 or inside
the uncommitted transaction for output 33. Both leave 32 durable readings.
Recovery validates the program, schema and contiguous receipts. It reexecutes
the same deterministic guest from its first input and compares replayed
outputs before recording new ones. Obsolete receiver epochs cannot append.
A competing spawn at turn 40 is denied. Cancellation during that output
retains the live quota until the callback drains. The next run reuses the
same gate and finishes with 64 unique readings.

The observer counts actual lease identities, logical charge vectors and
retirements in the two surviving invocations. It cannot measure process RSS
or inspect cleanup after SIGKILL. The SQLite sink is an independent oracle
for these deterministic outputs. This test does not restore guest stacks or
heap snapshots and cannot generalize to arbitrary external effects.
