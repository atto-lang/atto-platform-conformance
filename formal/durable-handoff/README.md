# Durable handoff model

Run `bash check.sh /absolute/path/to/tla2tools.jar` in this directory.
CI checks the SHA-256 of the TLA+ 1.7.4 distribution before running TLC.

The model projects a single logical stream and one stable operation key through
at most three writer epochs. The host verifies directory grants. Claim models
the atomic transition binding the next grant to a fresh storage fence.
Old endpoints remain reachable. A crash followed by replacement is represented
by a claim with all durable data retained. A delayed effect confirmation and
a durable sender acknowledgement can arrive in either order.

The safety properties require that publications follow restoration, an old
endpoint cannot commit, application occurs at most once and receipt retirement
waits for both acknowledgements. Under weak fairness of recovery, publication,
application and both acknowledgements, a queued call eventually retires.
There are finitely many ownership changes. An unavailable authority, perpetual
partitions or a sender which never acknowledges invalidate those assumptions.
Terminal states may stutter. The model does not require new traffic.

TLC 2.19 visited 189 distinct states in the safe configuration. Four controls
must fail on the named invariant. A parser error or an unrelated counterexample
does not count.

| Change | Required violation |
|---|---|
| Accept a write from an earlier published endpoint | Fenced |
| Advertise a route before restore | Ready |
| Treat a retired operation as new | Once |
| Forget the receipt before effect confirmation | SafeRetirement |

This abstracts one atomic local transaction and a trusted authority. It
does not establish an implementation refinement, a Raft proof, physical
durability, duplicate suppression at an external service or progress under
unbounded churn.

## SQLite history check

The workflow also installs `actor_history.rs` as an integration test in a
checkout of atto-open-infra/atto-eventlog.rs at
`4c5c8030ba9f4d20d87db631274c3c0dd4c12185` and runs
`cargo test --locked --test actor_history`. Use a disposable checkout
with no existing `tests/actor_history.rs`.

For each of 3, 5 and 7 **senders**, the independent counter oracle runs
132 operations and replaces the writer once per operation, rotating the
handoff through six boundaries. It refreshes authority without changing
the incarnation, checks the event sequence across two page boundaries,
keeps stale handles, and drops the first downstream confirmation. The sink
records 132 unique deliveries in 264 attempts per run. The test exercises
one local SQLite database per run. It does not simulate a network quorum.

## Replicated journal check

With the same pinned journal checkout, copy `handoff.rs` to
`net/tests/handoff.rs` and run
`cargo test --locked --manifest-path net/Cargo.toml --test handoff -- --test-threads=1`.
Each voter is a separate process on the same Linux host. Start with five
voters and change membership to 3, 5 or 7 before appending. Stop the
leader and enough other voters to leave exactly a majority alive.

The new owner must observe all 16 earlier events and return the original
receipt when the last call is retried. The old connection may report
`Unknown` after a transport retry. A direct append using the old epoch
at the new leader must return `StaleEpoch` with the new epoch. After
16 more appends and restart, read every voter individually and require
the same 32 events in order.

This tests the replicated journal's Stream API. The SQLite actor mailbox
above uses a separate local storage profile. Physical host loss and
power failure are outside both checks.
