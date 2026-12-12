# Tenant ledger v2: reference evidence and runtime obligations

This extends the existing tenant admission and hosted permission contracts; it does not replace them or certify any isolation profile.

## Executed local reference

Node 22.16.0: 13/13 tests passed. The state-space test replayed 88 distinct abstract states and 1,232 attempted transitions (308 accepted, 924 rejected) against the serialized ledger. Model limits: two tenants, two resource dimensions (CPU/memory), one live ticket per tenant, a single non-replenished CPU window. The other tests cover all seven dimensions individually and simultaneous admission. The state-space driver restricts each tenant to one live ticket; this is not a constraint imposed by the production ledger.

Local mutation controls: three temporary modifications to the reference (refund consumed CPU, ignore retirement, omit aggregate host quota) each caused the finite state test to fail. The original source was restored; these controls are test sensitivity evidence, not runtime security tests.

Invariants: host/tenant live-resource charges equal admitted minus physically retired quantities; cumulative consumed CPU remains charged for the window; rejection changes no balances; closure denies new admission; cancellation does not imply physical retirement. CPU and memory bounds are checked on every reachable modeled edge, including rejected transitions. No proof of concurrent linearizability, crash durability, real physical reclamation or arbitrary dimensions/tenant counts follows from this finite exploration.

## Backend integration checklist (NOT_EXECUTED)

| Backend | Required independent integration |
|---|---|
| LLVM | Native actor arenas and scheduler; preserve charges through native owner retirement and old/new code overlap |
| Java/Graal | Tenant-local allocation and carrier budgets; physical retirement before credit refund |
| .NET | NativeAOT runtime tenant ledger and external-owner settlement |
| Wasm | Host-owned memory, worker, mailbox and operation accounting |
| Wasmtime | Store/fuel and host resource accounting; reconcile existing fuel refinement work |
| Forge | Native runtime quotas and generation leases |
| Cranelift | OresVM admission and continuation retirement |
| Rust | Runtime-owned budget/guest integration, distinct native and Wasm receipts |
| JavaScript | Host-mediated worker/tenant accounting; no claim of hostile confinement |
| Self-hosted Atto | Compiler artifact and runtime adapter evidence |
| Realtime | Bounded fixed-capacity profile, independently measured/proved timing |
| HDL | Explicitly report unsupported hosted resources; do not report as passing |

Each supported target must run compiled guest positive and negative tests against an independent host observer. Require exact compiler/tree, guest artifact, target, toolchain, stepful execution and resource balances. Reject unsupported semantics instead of silently weakening isolation. No backend is certified by this document.

Related work: conformance #2/#107/#216/#1865; LLVM #585/#715/#716/#782; Wasmtime #1/#2/#5/#6/#7; formal-verification #21 and model-checker.rs #4 are overlap candidates, not audited proofs. Preserve their distinct physical retirement and fuel refinements.

## Native concurrent reference (local execution)

The C++17 host reference in `tests/tenant-ledger-native-v2.cpp` uses a single mutex as a linearization boundary for admission, close, commit and settlement, bounded arrays (4 tenants/64 live tickets), checked unsigned arithmetic, and nonrepeating IDs. Numeric IDs and retirement observations are trusted host inputs, not guest capabilities. Exact tested Git blob: `74b5742bba7094e09889275c69f42d2024bd2ea2`.

Local GCC 14 optimized `-Wall -Wextra -Werror`, ASan+UBSan, and TSan runs each passed: 7 resource exhaustion cases, 200 concurrent single-slot admission races, 200 commit/close races, 16,000 stress attempts across eight threads and two tenants, and fixed ticket-capacity/identity reuse checks. The optimized/sanitized runs admitted 15,191 / 11,838 / 15,825 operations respectively (contention-dependent). The 13 JavaScript reference tests were also rerun successfully.

Proof sketch: every mutation occurs while the same mutex is held; admission checks every tenant and host coordinate before charging any coordinate, using subtraction to avoid overflow. Settlement removes a live ticket once, retaining consumed CPU; close prevents new admission and retains existing charges. Thus a serialized execution preserves the vector bound by induction, assuming correct trusted retirement and actual accounting inputs. This does not establish fairness, bounded lock latency, crash persistence, exhaustive interleaving coverage, physical resource observation, sandbox guarantees, or production compiler integration. No compiler parity cells are promoted. CI contains the explicit native reference and sanitizer commands; hosted execution remains unverified.
