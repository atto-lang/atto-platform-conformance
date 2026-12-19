# Pia/Par conformance integration and proof obligations

Status: DRAFT; independent bounded host model only. No compiler or physical GPU support.

## Overlap disposition

- atto-spec #756 is the proposed **shared integration RFC** (existing Bend `par` and Par `define protocol` candidate surface, O1–O9, device session and receipt binding); #757/#758 are complementary detailed safety obligations, not alternate grammar or an ABI. Reconcile before ratification.
- atto-spec #761 is the existing implicit-parallel manifest, fixed reduction tree and scheduler progress reference. Reuse it rather than adding a competing scheduler.
- atto-platform-conformance #2025 provides 16 pinned source candidates and source integrity. Prefer those exact sources for overlapping semantics; #2023 expands case coverage, backend-role inventory and independent finite exploration. Never count these as 56 distinct executed guest tests.
- atto-formal-verification #2 already models GPU fences/migration; our model is separate session admission, queue ownership, and finite interval certification. Do not use its host results as physical evidence.

Initial crosswalk (candidate, subject to exact fixture review): PPV1-001/004/005 and P02/P05/P12 (coverage/bounds); PPV1-102 and P03/P04 (aliasing, including read/write); PPV1-002/101 and P09/P10/P11 (arithmetic/failure laws); PPV1-003/103/105 and S01/S02/S03/S04 (linear endpoint, sequencing); PPV1-006/104 and S10/S11 (conditional progress); PPV1-007/108 and G06/G07/X02 (retirement/publication). PPV1-008/106/107 add certificate erasure, runtime code generation and tenant checks that this registry does not independently exercise. Preserve them.

## Host checks and mathematical scope

Run `node tests/pia-par-bounded-model-v1.mjs`. Pure algorithmic reference checks; no external dependencies. The initial V8 run of the functions serialized into that file explored 26 states and 87 edges, checked 1,596 interval configurations (85 admitted), and rejected 5/5 protocol mutants. Source head at that write: bf7f0ee07a1903abf6cfb69518310c628a78822a. This is not GitHub Actions evidence.

For all nonnegative integer n and endpoints 0 <= a <= b <= n, 0 <= c <= d <= n, two half-open write intervals partition [0,n) iff they are disjoint (empty intervals included) and (b-a)+(d-c)=n. Necessity: a disjoint cover has cardinality n, so the cardinalities add. Sufficiency: disjointness gives union cardinality equal to the sum; union is a subset of a finite domain of cardinality n, hence equal to the domain. This proof is for mathematical integer intervals, not target machine pointer arithmetic or strided views. The bounded enumeration cross-checks the implementation against a per-index oracle for n <= 6. Checked offsets, affine strides, read/write interference and arbitrary worker counts require additional proof; no generalization from enumeration alone.

Session model assumptions: two epochs, two accepted sends per epoch, capacity one, in-order receive, single logical terminal, explicit queue retirement on cancellation; atomic actions, no multi-session concurrency or actual wire/device operations. Conservation invariant sent = received + queued + reclaimed; credit <= 1; epoch changes only after terminal and no queue; rejected actions stutter; terminal outcome is stable within epoch. Safety only; no fairness/liveness, authentication, physical fence or compiler refinement proof.

## Compiler integration lanes (all NOT_EXECUTED)

| Role | Next admission slice |
| --- | --- |
| Java/GraalVM | Reconcile #1417 with #1435 (shared parser/AST/type/effect and ownership paths); validate real typed HIR and AOT. |
| LLVM | Reconcile #370/#672 shared Parser.cpp and CMakeLists.txt; #753 provider is OpenCL, not CUDA qualification. |
| Forge, Cranelift, Rust native | Same bounded CPU partition and deterministic reductions, then typed protocol transitions from real compiler IR. |
| .NET NativeAOT | Same source, statically emitted kernels/dispatch, no runtime codegen. |
| Wasm, JS, Rust Wasm | Worker/CPU execution and explicit unsupported GPU receipt unless independently admitted provider. |
| HDL, realtime, Atto self-hosted | Separate capability and scheduling profiles; no inference from native CPU success. |

All source candidates must use the existing proposal syntax and paired semantic positives; derive obligations from actual typed HIR, verify exact evidence and compare diagnostics/values. No unconditional deadlock freedom, silent CPU fallback or physical GPU certification from offline compilation. Rust native and Wasm are separate target profiles even though one repo owns both.

## CI/merge blockers

Atto conformance initial #2023 head has failed runs; sample run 49204970204 returned no job records, so no executed-test evidence. Related Java #1417 / LLVM #370 are nonmergeable snapshots; LLVM #672/#753 mergeable snapshots had no head PR run or review. The overlap above requires semantic integration, not dropping conflicting changes. No merge asserted. Candidate private carriers voxletra/atto-ci, benefactor-cc/atto-ci, athlet-o/atto-ci, scintilla-run/atto-ci had source-free probe runs without stepful success at inspection; capacity not established. No private tree copied.
