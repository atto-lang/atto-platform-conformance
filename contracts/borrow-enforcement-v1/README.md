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
