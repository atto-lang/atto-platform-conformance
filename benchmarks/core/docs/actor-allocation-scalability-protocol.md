# Actor allocation scalability qualification (candidate)

Companion to atto-spec #656–659 and Rust #1645/#1083; not a policy change. Existing private/untrusted profiles and Ref32 authority remain intact. Prior benchmark #15 measures defer/recover capture placement, not whole actor footprint.

## Workloads

Run fresh processes for 10k, 100k, 1m and (if admitted) 10m idle actors; repeat with one 64-byte state allocation, bounded mailbox traffic, 4 KiB and 1 MiB eligible ownership transfers, and termination/recreation churn. Compare pooled and private arena modes only when each supports the same workload. Record unsupported modes explicitly. Include Rust Actix/ractor and BEAM baselines with equivalent semantics; do not equate Ruby Ractor with Rust ractor.

## Measurement

Pin compiler/tree, runtime flags, allocator, OS, hardware, CPU affinity and limits. Record baseline and post-spawn RSS/PSS where available, logical live bytes, committed backing, retained pool bytes, actor count, mailbox bytes, throughput and latency percentiles. Shared backing is counted once at process scope; logical charges are not RSS. Measure after warmup and after quiescent termination; report retained capacity separately from leaks. Five independent process repetitions minimum, raw observations and median/range. No extrapolated results.

## Correctness gate

Verify unique ownership, denied foreign/stale references, transfer failure atomicity, quota exhaustion, cancellation, generation fencing and physical quiescence. Use real compiled guests for compiler qualification; host-only microbenchmarks are separate. Require payload checksum and terminal actor/message counts. Never weaken private or untrusted policy to make comparisons faster. No mandatory per-actor heap or 128-byte footprint is asserted as achieved.

## Status

Protocol only; harness adapters, exact-head executed CI and controlled hardware measurements pending. No results claimed.
