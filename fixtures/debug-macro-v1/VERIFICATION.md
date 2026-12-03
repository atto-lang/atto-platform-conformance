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


## Stack, ref32 actor heaps, and diagnostic ownership

The first scalar profile must preserve the operand's full logical width independently of reference representation. In particular, an i64 is an eight-byte scalar, not a compressed reference. Native backends should keep nonescaping scalars in SSA/registers or bounded stack slots, spill only as required, and keep actor-owned objects in their own arena. An escaping or suspension-live value needs a verified frame/region lifetime; a stack address cannot be retained by the diagnostic queue.

The existing Java compressed32 proposal [#1146](https://github.com/atto-lang/atto-source.java/pull/1146), native arena integration [#1273](https://github.com/atto-lang/atto-source.java/pull/1273), and LLVM elastic arena proposal [#742](https://github.com/atto-lang/atto-source.llvm/pull/742) use actor-relative references with distinct domain/lifetime authority. The diagnostic system must never treat an encoded offset as a native address, export it to another domain, or retain a guest pointer, borrow, loan, slot identity, actor handle or heap pin. Equal offset words in two different actor domains do not prove object identity. No general aggregate renderer is admitted by this scalar pilot.

### Candidate bounded native diagnostic slot (not a standardized ABI)

- Separate arrays for u64 scalar bits, u8 scalar tag, u32 compiler-owned site-table index. A site-table index is not a ref32 heap pointer.
- Reserve capacity before execution; reject overflow, never grow/allocate in the producer. Check index bounds and immutable code-image lifetime. Host metadata retention must outlive already-detached records or use an independently owned bounded snapshot; no pinning an actor heap.
- At 256 slots the logical primitive array payload is 3,328 bytes (256 x (8 + 1 + 4)); exclude array/alignment/control metadata, site table, consumer buffers and allocator overhead. Native layout and WCET remain unverified.
- Producer publication copies primitive data only, preserves operand result and failure path, and drops on full/denied/revoked/contended admission. Consumer detaches a record and scrubs its slot before reuse; revoke scrubs all undelivered slots. A single ordered host consumer is required for external FIFO output. Detached data is outside the close-recall guarantee.
- Invariant: every live queued slot is in the bounded ring and has an admitted primitive tag plus immutable host site descriptor; empty slots have zero primitive payload and null/invalid site. Enqueue changes exactly one empty slot; dequeue clears exactly one live slot; close clears all slots. Induction over atomic queue transitions preserves storage separation and absence of guest references. This is an abstract safety argument, not a compiler escape-analysis, memory-model, remanence, GC or hard-real-time proof.

Java PR #2724 now uses preallocated long[], byte[] and immutable host Site[] (not a packed native ref32 layout). The producer no longer constructs UTF-8 records; poll renders outside the producer lock. The scalar/tag arrays require 2,304 logical bytes at capacity 256, plus the actual JVM reference array and all metadata/overhead. Local JDK21 tests: 32 storage checks, 23 scalar tap checks, 224 context-port checks, repeated 10 times; 35 encoder checks also passed. Exact tested blobs and bytecode-scope evidence are in the Java PR. The producer offer method contains no explicit allocation opcodes; the compiler identity map, boxed evaluator, JVM locks and consumer still prevent a process-zero-GC or hard-RT claim. All guest/AOT/backend execution receipts remain pending.

Required follow-up: real compiler escape/ownership analysis, verified source-to-SSA/native frame lowering, allocation-instrumented root and actor execution, fixed site-table lifetime across hot reload and retirement, stale/cross-domain ref32 negatives, target-specific sanitizer and exact-head compiled guest tests. Actor-local debugging remains disabled until these obligations and permission semantics are met.


## Native queue executable refinement witness (LLVM host substrate)

LLVM [#859](https://github.com/atto-lang/atto-source.llvm/pull/859) now contains a C11 host-private fixed-capacity queue with uint64_t payloads, uint32_t site indices and uint8_t tags, independent of guest ref32 handles. Exact integration head f71958d038bf1c839bc5620b3f1abdb31cfdb904. Source blobs: header e0b3012f058470d056386f02de1274b1c64f1e65, implementation fbc26333123adea70983130a79186479d71bf0f0, test 325b0a8d6ff8de06bb5756c7e59975ea2f4f9737. Compiled these three exact files locally using GCC and Clang, each O1 and O2, strict C11 warnings, ASan+UBSan, pthreads and leak detection; four of four runs passed. Each run replays 470,596 length-six operation traces (7^6 operations, capacities 1 and 2, enabled and denied), 2,823,576 transitions, against an independent FIFO model, checking every physical slot after each step. Additional tests fill all 256 slots, validate full-width scalar and site-index 65535/65536 boundary, deny malformed bool/location/tag payloads, force contention, and stress two producers and a single consumer across close. Empty slots are logically zeroed and detached outputs are independent scalar records. Optimized queue object on the tested host had no undefined external symbols (not an entire runtime allocation proof). CTest registration authored, full repository build/CTest NOT_EXECUTED.

The acquire/release atomic try-admission protocol serializes mutations while leaving the producer free to drop on contention. Initialization checks that the atomic lock is lock-free on the target. This does not establish wait-free execution, a WCET, secure physical erasure, concurrency linearizability over all schedules, or target-independent lock freedom. The bounded oracle is sequential replay plus a concurrent stress test, not a mechanically checked C memory-model proof. The queue's trusted host must own initialization, authorization, retirement, and immutable site-table lifetime; closure cannot recall detached records. Neither an untrusted source nor an actor may pass a queue pointer, forge an authorization flag, or reinterpret an index as a heap reference. Native lowering, actor-owned heaps, code-image lifetime integration, and executable guest parity remain NOT_VERIFIED. Forge, Cranelift, Rust, .NET, Wasm, JS and HDL should implement the shared observable contract with their own representation/admission gates, not link a C ABI blindly.


## Detached metadata and code-image lifetime (native host witness)

LLVM #859, head 4dd8c3e9ebaf4dc6dadfbfad6d0868afb7a372a7, adds DebugImagePortV1 as a host-only wrapper around the bounded queue. The immutable approved site table is copied once at initialization, and contains no pointers into guest storage. Admission requires the matching host-assigned image epoch, in-range site index, matching scalar kind, and trusted authorization. Poll copies scalar bits and the full approved site descriptor to independent host storage while excluding closure. Close discards queued data and clears the local metadata. The consumer must own detached storage and control its own retention. The host must ensure epoch uniqueness, trusted metadata approval, and quiescence before freeing or reinitializing port storage; the wrapper does not prove these external conditions. No actor heap reference or pin is retained. The first ASCII metadata profile supports up to 32 sites with 127-byte paths and 511-byte excerpts. Actual x86_64 host sizes: 24,240 bytes per preallocated port and 680 bytes per detached record. Do not allocate the entire port on an actor stack; use budgeted host control storage. These sizes are target-specific and not a guest ABI.

Abstract invariants: each admitted queue entry references only its own live immutable site table; wrong image epochs cannot enqueue; a successful poll copies all required metadata before its slot is lost; closing one port cannot alter a detached snapshot or another port. Induction: initial copied table is independent; enqueue validates epoch and tag without changing table; dequeue copies by value under the same outer admission lock; close zeros only the closed port. This is a conditional safety argument assuming atomic transitions, fresh uniquely identified ports, trusted calls, no aliases between output and port, and physical retirement after quiescence. No concurrent C memory-model theorem or secure physical erasure is claimed.

Executed exact component files locally under GCC/Clang O1/O2 ASan+UBSan with leak detection: four of four lifetime tests and four of four two-image model tests passed. Lifetime tests cover 50 concurrent producer/close trials per configuration; model tests exhaust 131,072 length-five traces and 655,360 transitions per configuration, capacities 1/2 and enabled/denied profiles, comparing the actual implementation to independent FIFO state and verifying detached snapshots after every transition. Three local deliberate mutants (epoch gate disabled, close metadata scrub omitted, detached epoch corrupted) were detected by assertion failure; mutation script is not committed. Source blobs header 899535714f97f46507f269b520fc2a207cd2a189, implementation e75ec8bf9fcc3ae3ff43cb414e590f1dd795d09f, lifetime test 221f5c11c16f2c5d40d9d18ebe6c441ff490a27d, model test 4cd36a9665f9668b1da31a574bc82525153c73a5. CTest registration authored; full CMake/CTest and guest lowering unexecuted. All backend profiles should adopt equivalent image-lifetime and detached-value contracts, not necessarily this C representation.
