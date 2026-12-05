# Reactor mixed-load evidence gate (proposal)

Build on [integrated reactor acceptance #659](https://github.com/atto-lang/atto-platform-conformance/issues/659), [cancellation hook #1225](https://github.com/atto-lang/atto-platform-conformance/pull/1225) and [legacy NIO #280](https://github.com/ores-truffle-oreslang/oreslang-platform-conformance/issues/280). The delta is mixed-load evidence, not another generic NIO suite.

Scenario IDs:
- RML-01: one socket read remains pending while a second actor returns a known value; deterministic barriers, not timing sleeps.
- RML-02: fill DATA by count and independently by bytes; extra send rejects or waits as declared; supervisor CONTROL still arrives.
- RML-03: enumerate cancel, completion and close schedules; one terminal result, physical pin held until quiescent, no stale generation resume.
- RML-04: CPU loop cooperates while unrelated requests progress; record max observed delay, not a hard RT proof.
- RML-05: slow consumer plus disconnect: bounded retained bytes, no unbounded retry and all credits return after quiescence.
- RML-06: a foreign unknown or conflicting critical-state borrow across suspension fails before executable IR.
- RML-07: instrumented and uninstrumented execution return the same guest result under exporter congestion.

Evidence per scenario: exact compiler commit/tree, fixture blob, target profile, emitted artifact hash, actual commands, exit/assertion results, executed steps and raw logs; record host model, compile-only and executed guest separately. Required targets java (JIT and guest AOT separately), llvm, rs/wasm host, net NativeAOT, forge, cranelift, js; hdl/embedded where contract is applicable. Unsupported must identify profile restriction. Never mark not_executed or host-only passed for guest parity. No performance claims from this manifest.
