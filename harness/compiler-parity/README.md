> **AI agent instructions (organization-wide):** Before working on code, issues, or pull requests, read and follow the [organization `AGENTS.md`](https://github.com/atto-lang/.github/blob/main/AGENTS.md), including its **merge-first stealth-development policy**. Honor any repository-local `AGENTS.md`, explicit holds, and GitHub-enforced rules.

# AttoLang compiler parity harness

## Guest execution requirements

Every supported Atto deployment requires **full guest AOT**, including development, tests and debugging. OresVM hosts compiled code and owns scheduling, isolation and lifecycle. It must never interpret Atto source, AST, IR or bytecode. Every reachable path must work with JIT disabled. Reject unsupported programs before executable output.

Only optional optimization of existing AOT code and authorized instrumentation of side effects (such as logging and tracing) may use JIT. Never use it for initial compilation, missing targets or recovery. Sealed builds disable JIT entirely. Preserve application effects and cleanup when probes are disabled, refused or removed. Qualify zero guest tracing GC and process zero GC independently.

Test the same image, inputs and scheduler mode with JIT disabled first. Compare application output, errors, required effects, cancellation and cleanup separately from authorized telemetry. Preserve unsupported or unexecuted status when evidence is missing.


Differential testing and behavioral parity verification across AttoLang compiler backends.

## Naming migration and language authority

The current home is [harness/compiler-parity in atto-lang/atto-platform-conformance](https://github.com/atto-lang/atto-platform-conformance/tree/main/harness/compiler-parity). Open issues and pull requests in [atto-platform-conformance](https://github.com/atto-lang/atto-platform-conformance). Run the commands in this guide from the harness directory.

```sh
git clone https://github.com/atto-lang/atto-platform-conformance.git
cd atto-platform-conformance/harness/compiler-parity
```

[atto-spec](https://github.com/atto-lang/atto-spec) defines the language contract. Use `.atto` for new source. The parity runner follows single- and double-quoted relative imports. A path without an extension inherits the importing file's `.atto` or `.ores` suffix. A missing `.atto` dependency fails even if a legacy sibling exists. Keep pinned `.ores` fixtures and published wire identifiers intact.

For the import graph, a local symlink that preserves the source suffix resolves to the same file as a direct import. A link outside the corpus or across source suffixes fails. On Unix the runner also rejects files with multiple hard links because no single path identifies the source.

## Purpose

Compare same-program semantics across independent compiler/runtime backends.

## Repository responsibilities

- Keep interfaces, schemas, and behavior documented in a backend-neutral form where applicable.
- Use test fixtures and reproducible evidence to distinguish proposed behavior from implemented behavior.
- Record breaking changes, migration notes, and dependencies on other AttoLang components.

## Validation

Check the import graph and backend inventory from `harness/compiler-parity`.

```sh
cargo test --locked --manifest-path tools/parity-runner/Cargo.toml -- --test-threads=1
node --test tests/atto-backend-inventory.test.mjs
```

Validation should rely on checked-in tests and exact-commit CI results. When reporting parity, distinguish **passed**, **failed**, **unsupported**, and **not executed**. Avoid inferring guest-runtime support from host-only tests.

## Status and development

Consult the harness source and the [repository workflows](../../.github/workflows) for executable checks and build commands. Contributions should preserve compatibility with the canonical language contract.

## Ecosystem

- [AttoLang](https://github.com/atto-lang)
- [Language specification](https://github.com/atto-lang/atto-spec)
- [Cross-platform conformance](https://github.com/atto-lang/atto-platform-conformance)

## Harness ownership and contribution routing

**Belongs here:** Differential execution harnesses, normalizers, mismatch triage and regressions across independent AttoLang compilers.

Keep canonical semantics in [atto-spec](https://github.com/atto-lang/atto-spec). The [parent conformance repository](../../README.md) tracks primary feature fixtures and formal backend receipts.

**Security and portability boundary:** Compare identical source and equivalent flags/inputs; include diagnostic and rejection parity, deterministic replay and exact-head executed negative cases.

AttoLang is the canonical project name; new source, examples and documentation use `.atto` and the `atto-lang` repository organization. This README defines scope, not feature readiness.

**Acceptance:** name the exact source SHA/tree, runtime/toolchain, positive and negative checks and execution receipt before claiming support. Host-only tests and empty CI steps do not prove guest execution.

## Legacy provenance and transfer verification

The archived repositories `ores-truffle-oreslang/oreslang-compilers-parity-testing` and [atto-lang/atto-compilers-parity-testing](https://github.com/atto-lang/atto-compilers-parity-testing) have distinct numeric GitHub repository IDs. Preserve these identities in historical receipts and evidence. AttoLang's canonical developer and compiler CLI names are `atto` and `attoc`. Verify their availability separately for every backend and preserve working legacy package and CLI aliases.

[atto-lang](https://github.com/atto-lang) owns language and portable tooling; [atto-co](https://github.com/atto-co) separately governs managed infrastructure, tenant hosting, identity and billing. Any future original-ID transfer or commercial carve-out requires separate owner authorization and independent security review. Inventory exact SHA/tree, numeric ID, access, protections, PRs, releases, packages, runners, secrets, deploy keys, apps, webhooks, Pages, consumers and rollback ownership; verify identity and retest after an authorized transfer. Never mirror private source without authorization. Zero-step jobs are NOT_EXECUTED; host/reference checks are not compiled guest evidence.

## Checked stdio and nominal ADT pattern parity (draft)

The draft [stdio/on-is parity contract](docs/stdio-adt-is-parity.md) defines the 11-backend target matrix (`contracts/v1/stdio-adt-parity-v1.json`), Rust anti-forgery tests (`tests/stdio_adt_parity.rs`), and a fail-closed **actual compiler + compiled guest** runner (`tools/run-stdio-conformance.mjs`). Run `node --test tests/stdio-conformance-runner.test.mjs` to validate the runner's guardrails; this **does not run a guest**. Real per-backend conformance requires an explicit compiler/runtime configuration and exact pinned Git heads. All eleven backends remain `NOT_EXECUTED` until independently verified target-specific source-compiled execution or an explicit HDL unsupported-profile receipt exists.

## Canonical Atto source backend inventory (migration-safe)

The separate source-free inventory at contracts/v1/atto-backend-inventory-v1.json pins all eleven Atto compiler repositories to their numeric GitHub repository IDs, 2026-11-21 main commit/tree SHA pairs, branch protection and sampled CI admission status. It is an immutable historical snapshot, not a live compliance decision or a private-source transfer grant.

Run node --test tests/atto-backend-inventory.test.mjs to deny missing/renamed backends, repo-ID spoofing, fabricated guest passes and zero-step CI impersonation. The older manifest.json and contracts/attolang-semantic-floor-v1/contract.json include historical Oreslang sources (not current AttoLang examples); they are not automatically a canonical Atto roster. The new test cross-checks PR #23's eleven-backend stdio/ADT matrix.

All eleven source main branches were unprotected at the time of this audit. Ten backends' sampled latest CI jobs were zero-step and runner-unassigned (including the older Atto self-hosted run 44175114352), while no recent workflow was found for realtime. No compiled Atto guest parity was verified by these metadata checks. Future guest claims require identical .atto fixture blobs, source/toolchain identity, real executed test steps, nonzero runner identity, observed guest output, independent review and source export authorization.

## Actor frontier source graphs

The actor mailbox-sequencing and application-message-fencing legacy `.ores` graphs are unvalidated candidates with exact stdout and empty stderr oracles. The default inventory comprises 36 legacy programs, 18 positive multi-file checks and two negative probes (56 cases, 336 required-backend cells); inventory is not execution. Keep canonical `.atto` actor-critical inventory and independent backend evidence gates separate. Unsupported actor/async features, infrastructure failures and backend-specific rewrites never count as parity.
