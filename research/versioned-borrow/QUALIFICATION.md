# Explicit versioned borrowing — research contract, non-normative

The ordinary borrow checker and critical-read/write semantics do not change. An explicit versioned object allows a read loan of a published immutable generation to coexist with an exclusive writer of a different slot. Publication is the linearization point for a completed write, and successful load/pin/revalidate is the read acquisition linearization point in the SC reference abstraction.

## Required shared cases

| ID | Required observable behavior |
| --- | --- |
| VB01 | A pinned old snapshot retains both fields across publication. |
| VB02 | New acquisition observes the new complete generation. |
| VB03 | Load/pin racing publication retries or rejects the stale candidate; no payload access before validation. |
| VB04 | Slot reuse after two publications does not validate a stale generation token. |
| VB05 | Cancellation request does not release a live loan; physical retirement releases it once. |
| VB06 | Failed staged write leaves both published fields unchanged. |
| VB07 | Writer cannot reuse a pinned old slot. |
| VB08 | Successful replay restores both fields before the next write. |
| VB09 | A borrow escaping its guard is rejected by the compiler, including return and capture. |
| VB10 | Suspension holding a guard is rejected unless an explicit supported bounded-lifetime profile permits it. |
| VB11 | Generation exhaustion fails closed or uses a separately proven safe rollover scheme. |
| VB12 | Writer progress is not claimed wait-free; backpressure and resource bounds are explicit. |

VB01–VB08 have related reference-model transitions/invariants, not compiled guest receipts. VB09–VB12 are unqualified obligations. The reference model does not prove compiler lowering, unbounded safety, multiwriter correctness, weak memory, or actual operation-log replay: payload replay is an abstract deterministic transition.

## Backend admission

Java, LLVM, Rust, Cranelift, .NET, Forge, Wasm, JS and HDL each need a target capability declaration, real source fixtures and diagnostics, exact-head executable receipts and a target-specific memory/lifetime argument. A single-threaded JS or Wasm target must not claim shared-memory atomics or cross-worker pin safety from this model. HDL must specify the clock-domain and arbitration assumptions. Unsupported target profiles must fail closed. No backend is certified by this research branch.

## Next proof obligations

Refine load/pin/validate, writer drain and reclamation to actual atomic operations and prove happens-before ordering under each target's memory model. Add multi-operation replay with independent oracle, cancellation during suspension, overflow, duplicate retirement, writer failure, and scheduler-aware resource bounds. Use Loom or equivalent weak-memory model checking, native sanitizer stress, and actual compiler/guest differential conformance. Do not infer progress from finite safety exploration.

## Retirement and saturation reference slice

The separate `retirement_generation.mjs` finite SC model explores two reader slots, at most two ticket issuances per slot, and two publications. Baseline: 731 reachable states and 1,788 transitions without violation. Five fault variants produce counterexamples: premature release on cancellation, duplicate retirement, stale retirement against a reused handle, ticket wrap and publication wrap. The fault-free state graph uses disabled transitions for rejected operations; it does not test a guest error result or runtime callback. VB05 and VB11 now have bounded reference evidence only. Full generation identity and physical completion are required before exactly-once retirement; target implementations must supply actual atomics, memory-order arguments and compiler/guest receipts. Saturating counters are a proposed fail-closed strategy, not a requirement to use a particular width or an unbounded liveness guarantee.
