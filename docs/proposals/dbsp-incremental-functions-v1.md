# Require executable incremental function and Z-set conformance

Add real compiled guest fixtures: canonical revenue lambda, empty input, duplicates, insert/delete/update, zero consolidation, signed weight and overflow, map/filter/group/sum, simultaneous two-sided join deltas, recursive convergence and unsupported recursion. Compare every committed epoch against independent full evaluation oracle; randomized sequences and negative controls dropping cross term, retractions and dependencies. Verify independent instances, dynamic branch/absence dependencies, unchanged reuse counters, cancellation/failure atomicity, snapshot version validation, bounded live allocation and actor teardown, checkpoint/replay, duplicate and reordered delivery, backfill/live cutover. Reject untracked effects and unsupported modifiers. Test Java/Rust/LLVM/.NET/Cranelift/JS/Forge and applicable Wasmtime guests in single/multithread modes. Require exact head/tree, commands, nonzero executed steps, outputs and memory receipts; no parser-only or model-only parity. Status NOT_EXECUTED until evidence.

## Shared constraints
AI attribution: OpenAI GPT-6.2 Sol (Instant).
Coordinate with https://github.com/atto-lang/atto-spec/issues/1063 and https://github.com/atto-lang/atto-platform-conformance/issues/2385. DBSP-inspired algebraic updates complement dependency-based selective recomputation. Full AOT, zero tracing GC, actor isolation, bounded retained state, deterministic ownership-based reclamation, single-thread guest and multithread parity. No implicit global cache. This is a design-only proposal, not implemented or qualified.
Canonical syntax:
```atto
incremental fnc revenue(orders: ZSet<Order>) -> decimal {
    return orders.sum(|o| -> o.price);
}
```
