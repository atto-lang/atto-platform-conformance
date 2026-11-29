# Contextual allocator lifecycle reference model

Run `node tests/contextual-allocator-lifecycle-model-v1.mjs`.

Companion to atto-spec#294, Rust #759 and LLVM #1170. This is a finite
transition-system reference, not proof of an actual allocator, compiler or
native binary. One arena owner, one borrowed contextual handle, one in-flight
construction, three sequentially initialized owned fields and generations
0..2. Revocation occurs only at quiescence. An exhausted generation retires
rather than wraps. No concurrent in-flight retirement, multiple handles,
actual byte quotas or FFI are represented.

Expected invariant: binding has no allocation effect; invocation requires
live current-generation same-owner authority; charge iff a transaction or live
object exists; publication requires all fields initialized; rollback/destroy
clean up in reverse order and release reservation once; OOM changes no state
and cannot fall back; normal close denies an outstanding borrowed context.
BFS exhausts all reachable states, with shortest counterexample traces for
nine intentionally unsafe transition mutations.

The baseline explored 67 states, 102 admitted transitions and 836 denied
transitions. All nine mutants were detected in the authoring V8 execution.
No compiler or guest execution is implied. The native/runtime proof must
connect each operation to a typed HIR/MIR event, an authenticated allocator
generation and owner, checked quota, exact rollback, and actual allocation
instrumentation. The shared contextual fixture corpus #710 and existing
allocation receipt gate remain independent. All allocator-backed compiler
profiles NOT_EXECUTED; do not label these results zero-GC/AOT certification.
