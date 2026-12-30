# Mandatory compiler borrow checking

This gate applies to **every** current and future `atto-lang/atto-source.*` compiler. The [inventory](compiler-inventory.txt) records the 22 repositories discovered on 2026-12-30. It is a minimum coverage list. Union it with the live organization inventory for each run. No backend gets an exemption for its target, maturity, host language or absence from a historical matrix.

[Atto specification, chapter 4](https://github.com/atto-lang/atto-spec/blob/ae0e53e3bdfbda73dedd62a3e027fe65fb34477d/spec/04-ownership-and-memory.md#compiler-enforcement-and-independent-verification) defines the rule. [atto-borrow-checker.rs](https://github.com/atto-lang/atto-borrow-checker.rs) is the authoritative standalone reference checker. Each compiler implements **complete checking in its own normal compilation passes**. A compiler must never call, link, embed or depend on the reference checker. This supersedes the sharing option in the early model proposal.

## Execution boundary

1. Build the production compiler and compile the fixtures in an isolated environment without the reference executable, crate or service. Audit build dependencies, linked objects and the subprocess tree. Check ordinary execution, check-only, optimized, incremental and cached paths. Require the same local semantic checks before emission. An exporter may observe the compiler's own checks. It cannot supply missing enforcement.
2. Pin source, compiler, spec, contract, runtime and verifier revisions and hash actual input and output bytes. Independently inventory all functions, operations, places, reachable normal and exceptional edges, effects and emitted artifacts. A claimed list copied from the exporter cannot prove completeness.
3. Only the external conformance runner invokes the standalone reference. For typed graphs use `atto-borrow-conform cross-check REPORT --source-inventory INVENTORY --require-mir --require-agreement`. Compare each function and the actual compiler process decision, including normalized diagnostic categories. Check pre-typing language errors separately. Never count a syntax rejection as ownership proof.
4. Execute accepted guests. Inspect an initially empty artifact destination after each rejected build. A wrong diagnostic, executable or partial target output, unavailable graph, permissive or stricter result, missing runner steps or unsupported rule blocks qualification. Resolve disagreement against the spec and add a regression before replaying both implementations.
5. Cover all features and every entry point, including lifetimes, aliasing, ownership transfer, cleanup, exceptional exits, suspension, tasks, actor boundaries and foreign calls. A successful subset cannot establish complete conformance.

## Executable minimum

`gate.py` checks coverage and consistency of **externally verified** observations for the [40-case baseline](../borrow-checker-v1.tsv). A complete inventory includes all current implementations, even those with zero available results. The caller supplies a fresh organization listing and audited observations from the two isolated stages. Test fixtures in this directory are synthetic. They cannot certify execution, instrumentation integrity or general completeness. No compiler is promoted by this change.

Run `python3 -B -m unittest discover -s contracts/borrow-enforcement-v1` to exercise the gate. The actual guest replay and typed graph comparison run separately. Missing evidence fails this gate.

### Observation requirements

Supply each row's ordinary compiler decision (`compiler_exit`, `artifact_bytes`,
`guest_exit`, `local`), standalone reference decision (`canonical`), the two
source digests, repository and case, and the existing independence and
coverage fields. The following receipt fields are required as well:

- `identities` pins the `compiler`, `runtime`, `reference`, `spec` and `contract`
  by Git `revision` and `tree`. Compiler, runtime and reference additionally
  carry `sha256` of the actual executable or executable inventory. A runtime
  from an external release may use its exact `version` and `sha256` instead.
  The spec, contract and reference are consistent across the entire run, and
  compiler and runtime identities are consistent across each repository.
- `boundary` contains SHA-256 identities for `compiler_environment` and
  `reference_environment` (distinct isolated environments), plus the audited
  `build_dependencies_sha256`, `linked_objects_sha256`, `subprocesses_sha256`
  and `entrypoint_inventory_sha256`. The last identifies an independent census
  of production compiler entrypoints, including all available modes.
- `comparison` contains `inventory_sha256`, `compiler_report_sha256`,
  `reference_receipt_sha256`, `inventory_checked`, `require_mir`,
  `require_agreement`, `functions_expected` and `functions_agreed`. The
  checked inventory includes the independently enumerated ownership facts
  and edges described above. The three flags must be true, and the nonzero
  expected and agreed function counts must match.
- `entrypoints` maps each mode to an audited receipt. The minimum census is
  `check`, `ordinary`, `direct-run`, `debug`, `optimized`, `incremental`,
  `linked-package` and `cached`, plus any additional production entrypoints.
  `check` and `ordinary` are required. A mode with no separate implementation
  may have `status: not-present` and `receipt_sha256` of its independently
  audited absence. Presence, absence and entrypoint kind must remain
  consistent across a compiler's cases. Skipped or unsupported cases in a
  present mode fail. In incremental and cached modes the runner must exercise
  the reuse/invalidation path, including stale positive ownership decisions;
  a fresh cold compile cannot establish that mode's correctness.
- An executed entrypoint has `status: executed`, `kind: check` or
  `kind: build-run`, `receipt_sha256`, `source_sha256`,
  `compiler_binary_sha256`, `destination_empty_before`, `local`,
  `compiler_exit`, `guest_exit`, `artifacts` and `executed_artifact`.
  The ordinary path and each present build/run mode must produce the correct
  native, managed or other target artifact and execute that exact artifact
  on a positive case. `artifacts` lists all destination entries as relative
  `path`, `kind` (`file` or `directory`), `bytes` and `sha256` (null for a
  directory). The executed artifact identifies its `path` and `sha256` and
  must be a nonempty file in this inventory, with the actual guest exit 42.
  Rejections and the check-only path must leave the destination empty, including
  zero-length files, and have null `guest_exit` and `executed_artifact`.

The gate consumes independent, already-verified observations. Digest fields
identify the retained receipts and do not authenticate a producer by themselves.
An external runner must validate the referenced bytes, exact commands, input
and output identities, process outcomes and audited isolation before invoking
the gate. In particular, no compiler-supplied status summary, invented absence
receipt or self-reported reference dependency flag can substitute for that audit.
This baseline is a necessary qualification check and does not itself certify
complete checking of all Atto programs.

## Current source and archived evidence

The current qualification inputs for the [write-loan acceptance](current/BCV1-007.atto)
and [conflict](current/BCV1-008.atto) use call-site `borrow!`. The resolved
`borrow! mut` formal requests exclusive access. The original v1 experiment's
two write-loan files are frozen to their historical Rust/Wasm receipt hashes.
The current gate hashes the new sources and refuses those old receipts.

The local binding cases use `set` for assignment. BCV1-019 tests a writable
`val` owner and BCV1-020 tests a read-only `const` owner, as required by the
[local capability table](https://github.com/atto-lang/atto-spec/blob/7ce15189e646173dbc8d80ec3b6c83fb43d8c4fa/spec/27-implicit-const-and-const-mut.md#local-binding-capability-table-v2).
Passing one of these cases requires the intended behavior or diagnostic.
Failure on an unrelated expression or an unsupported feature earns no credit.
