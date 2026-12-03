# Debug expression macro — portable verification obligations

Status: **DRAFT / GUEST_NOT_EXECUTED**. Normative proposal [atto-spec #466](https://github.com/atto-lang/atto-spec/pull/466). This is a shared test plan and abstract proof, not an implementation or release claim.

## Lowering contract

For an evaluated operand, lower to one typed evaluation followed by a best-effort bounded diagnostic operation on its original value and return that value with its existing ownership category. No speculative evaluation, hidden move/copy/share, dynamic formatter, runtime macro evaluator, or diagnostic-driven suspension. Abnormal completion bypasses success emission. A location-only invocation returns Unit. A denied/full/closed sink cannot change a completed operand's result. A profile without an admitted sink fails closed before executable emission. The debug operation is observable to the effect system; optimizations cannot duplicate/reorder it across guest effects. Any source metadata must be authenticated and privacy-filtered before code generation.

## Abstract safety argument

For a finite capacity C >= 1 and any finite set of uniquely identified invocations, model each invocation as idle, evaluated, failed, returned, or thrown. Its evaluation transition is permitted once, and increments its evaluation count from zero to one. Successful finish preserves the evaluated value; failure finish preserves the failure. Admission is optional and only occurs with successful finish, authorization, an enabled/unclosed port, and queue length < C. Poll removes the oldest admitted item; close atomically disables admission and clears the queue. Reenable is forbidden after close.

Inductive invariants:
- Initially the queue and admitted/delivered histories are empty, all evaluations are zero, the port is closed=false and enabled=false.
- Evaluation changes only one idle invocation and creates no diagnostic. Finish cannot create a second evaluation. A successful finish returns the same value; a failed finish cannot enter the queue.
- Admission changes the queue length by +1 under length < C, so length <= C is preserved. A drop leaves it unchanged. Poll removes one item and never returns a nonadmitted ID. Unique per-invocation IDs and at-most-once finish prevent repeat admission; removal prevents repeat delivery.
- Close clears the queue, disables the port and sets closed=true. Subsequent enable/admission transitions are forbidden. A record transferred before close is outside this revocation guarantee.
- Authorization is required at the admission transition, not merely at an earlier evaluation. Denied invocations cannot acquire sink authority from another invocation.

By induction over finite sequences of the specified atomic transitions, these safety properties hold in this abstract model. This mathematical argument is not mechanically checked for arbitrary cardinality, liveness, real-time behavior, memory-model ordering, source provenance or compiler refinement.

## Bounded executable witness

[Java #2724](https://github.com/atto-lang/atto-source.java/pull/2724) contains the standalone Java model at exact head 57002b43d1e5be1d7763b1225e6cc50c3860469a, model Git blob e059507ed47e48e5063d9f1e0711e97fe0e856f1. Local JDK 21 compilation and execution: 16 configurations (two invocations, all root/denied masks and context authorization flags, capacities 1 and 2), 1,175 reachable states, 2,708 transitions, 7/7 detected mutations. These are abstract-model results only. The queue abstraction treats admission, poll and close as atomic; no actual thread scheduling or Java heap is modeled. The JUnit wrapper is not executed.

## Backend obligations (not parity claims)

| Profile | Candidate lowering | Status |
| --- | --- | --- |
| Java/JVM | Checked AST / typed expression -> root port, explicit capability and authenticated source span | Host components and abstract model only; guest lowering absent |
| Java Native Image | Statically lowered guest expression, no evaluator or host fallback | NOT_EXECUTED |
| LLVM | Typed HIR -> SSA temporary/value, approved diagnostic ABI call | Canonical bare dbg rejection source authored in [#859](https://github.com/atto-lang/atto-source.llvm/pull/859); compiler tests NOT_EXECUTED |
| .NET Native AOT | Typed value/local -> bounded static diagnostic call, no dynamic reflection | NOT_EXECUTED |
| Wasm | Typed local/value -> explicitly granted host import; unavailable import/profile rejects | NOT_EXECUTED |
| Forge | Typed native value -> admitted runtime ABI | NOT_EXECUTED |
| Cranelift | Typed SSA value -> admitted runtime ABI | NOT_EXECUTED |
| Rust backend | Guest typed lowering, not Rust dbg! substitution | NOT_EXECUTED |
| JS | Exact guest integer/boolean representation and capability-checked diagnostic port, no host console fallback | NOT_EXECUTED |
| Realtime | Reject absent bounded, qualified sink; no unbounded blocking/managed allocations on hard-RT path | NOT_EXECUTED |
| HDL | Explicit unsupported-profile diagnostic unless hardware sink and timing contract are established | NOT_EXECUTED |
| Atto self-hosted | Equivalent checked guest compiler lowering | NOT_EXECUTED |

All backends must execute the nine pinned guest fixtures (or report unsupported); compare result, stdout/stderr, exact order and semantic rejection classes. The Java and LLVM admission-only diagnostics do not count as passing negative guest cases without the positive execution control.

## Required refinement work

Bind compiler source-span identity to immutable source bytes and an approved logical path; enforce redaction, scalar type and ownership admission; map each executable IR operation to one abstract transition; prove diagnostic insertion preserves operand evaluation and failure edges; validate both host and actor-local authorization and revocation; test actual concurrency and cancellation; execute native guest artifacts; verify no runtime macro engine or forbidden fallback. Strictly separate source-only, host, abstract formal, compiled guest, and native AOT receipts.
