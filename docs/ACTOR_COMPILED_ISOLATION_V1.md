# Atto actor isolation — contract v1

**Status: DRAFT / ALL TARGETS PENDING.** This is a single canonical `.ores` fixture with separate compiled guest and host-instrumentation acceptance requirements. This PR adds no backend lowering, compiler toolchain artifact, or authenticated runtime pass.

## One source fixture, six strict checks

Fixture: `contracts/v1/actor-isolation/actor-isolation-v1.ores`, pinned Git blob `a38e391a7beefb8b385513390ecf3a943411b2ed`. The backend adapter must compile the **same source bytes**, instantiate A and B from the same emitted actor type, and run both as actual guest actors—not fabricated host models or embedded precompiled IR. The fixture intentionally uses the currently existing scalar `on_message` ABI as a bootstrap; portable actor message syntax and scoped state-loan lowering still need backend implementation. Do not change the fixture in one backend while keeping its receipt marked compatible.

The six mandatory case IDs (in order) are:

1. `independent_private_state` — guest A/B independently mutate and retain state, including equal logical offsets backed by distinct physical actor allocations.
2. `foreign_actor_access_denied` — the compiler must reject an attempted foreign actor state reference with no output IR (negative companion source/adapter required).
3. `read_loan_blocks_A_mutation_B_progresses` — a live A read loan makes conflicting A mutation fail or defer while B continues executing guest code (backend-specific state loan emission required).
4. `destroy_A_preserves_B` — guest B proceeds after A's physical retirement, corroborated by host lifecycle instrumentation.
5. `stale_handle_after_reclamation_denied` — a generation-stale handle to retired A cannot alias a recycled slot and B remains valid; guest plus host evidence.
6. `private_state_scrub_before_physical_free` — host instrumentation observes private bytes zeroized immediately **before** the real allocator release and only after pinned loans and callbacks physically quiesce; no dereference after free.

Cases 2–6 are **not implemented merely because the source fixture compiles**. Each backend must add its corresponding compiler-negative, guest-state and authorized host probes. Reports omitting those checks fail. The first guest binary alone cannot satisfy the complete contract.

## CI and independent evidence

`src/actor-isolation-evidence-v1.mjs` validates the pending manifest and an *untrusted claim document*. Claimed records require: exact Git source commit/root tree/fixture blob; backend compiler source SHA/root tree, exact executable SHA-256 and proof of a pinned checkout; normal hosted-run workflow/attempt/job/runner identifiers; **separate executed compiler and guest steps**; all six registered cases; positive guest assertions or an explicit no-IR negative; and host pre-free scrubbing evidence. Missing registrations, all-zero provenance, skipped executions, synthetic-only host tests, and deliberate isolation violations must be rejected.

As of the v1 evidence hardening, `ci.executedSteps` must be an array of **objects**, not a list of strings. Each step has exactly `name`, positive `number`, `conclusion: "success"`, UTC `startedAt`, and UTC `completedAt`. Names and step numbers must be unique; numbers and timestamps must be ordered; the compiler step must appear **before** the compiled guest step. This shape gate rejects skipped, failed, pre/post, substituted, missing, duplicate and temporally inconsistent step claims. It does not authenticate claims: a separate verifier must fetch actual GitHub run/job/step metadata using approved credentials and bind every reported value to the run, commit and artifact receipts.

A JSON `builtFromPinnedCheckout: true` flag is **a claim, not independent proof**. Independent gate logic must fetch GitHub's immutable commit and tree, verify the exact compiler source build logs and executable digest, confirm run/job steps actually executed and inspect native/guest logs and host allocator hooks. `validateIsolationClaim` deliberately always returns `guest_runtime_pass: false` and `authenticatedGuestExecutions: 0`, even for a structurally complete claim. Do not promote the result to verified without independent authentication and full trace inspection.

The `npm test` conformance workflow automatically picks up `tests/actor-isolation-evidence-v1.test.mjs`. It checks pinned fixture bytes, all-six-pending status, and adversarial provenance, registration, skipped-job, false-negative-rejection, stale-handle, read-loan, and scrub scenarios. These are **source-free shape tests**, not backend execution.

## Execution modes

The inventory follows the library profile catalog. Inclusion records a pending target and makes no assertion of support. Actor capability and isolation apply independently of the selected core, alloc or std tier. Every new claim must identify its executionMode under the [execution mode decision](https://github.com/atto-lang/atto-spec/blob/main/decisions/2026-12-31-backend-execution-modes.md).

| Target | Accepted labels |
| --- | --- |
| Java | direct-jvm-classes, direct-jvm-jar, direct-native-image |
| Graal | truffle-jvm-interpreter, truffle-jvm-optimizing, truffle-native-image-interpreter, truffle-native-image-optimizing |
| .NET | clr-il, native-aot, dlr |
| Other targets | full-guest-aot |

A packaged Truffle interpreter remains an interpreter. Each execution mode needs its own evidence. The validator checks labels and document structure only. No record in this directory authorizes release.

## LLVM probe

Run `bash actor-health/check-isolation-llvm.sh LLVM_CHECKOUT LLVM_COMPILER CLANG` with a pinned compiler and its matching runtime on Linux. It links the emitted counter methods to the real runtime under ASan and UBSan. The driver replaces the entry point so each assertion waits for the handler's completion. Normal source sends only acknowledge admission.

The probe checks interleaved totals on distinct heaps. Both direct and nested projections from another actor reference in a message must produce `E_STATE_ACCESS`, exit 1 and no IR. It separately checks rejection of a plain field.

The host obtains a real read loan on A's fixed field after a compiled turn. B progresses while the loan is pinned. In A's next admitted turn a write must fail and a read must still return the old total. After release the compiled handler updates the same field. This measures the runtime loan boundary. Source-level loan emission remains unverified.

On Linux the linker intercepts the first heap constructor, its allocation and the matching free. The check observes the allocator's requested byte count and inspects that entire allocation immediately before the real release, once. The next checks reject A's retired reference before and after creating C and verify B's retained balance. This evidence covers a scalar heap, without proving address reuse, arbitrary object graphs or all execution modes. Independent authentication remains pending.

## JavaScript Worker admission

Run `node actor-health/check-worker-js.mjs JS_CHECKOUT` to exercise the supervised Node Worker host against the running-state policy in `v1.json`. The host test uses a trusted JavaScript handler. It covers ordinary and restricted DATA, startup, panic, retirement and sibling progress. Browser execution, Atto guest lowering and physical heap erasure require separate evidence.
