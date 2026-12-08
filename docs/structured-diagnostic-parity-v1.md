# Portable JSON diagnostic and trace parity inventory

2026-12-08 source inspection only; all nine compiler backends NOT_EXECUTED for the new profile. The tree OIDs below identify inspected main trees, not executable receipts. Search for diagnostic-format returned incomplete code-search responses, so absence of a CLI implementation is not asserted.

| Backend | Inspected main tree | Existing integration point or next audit |
| --- | --- | --- |
| java | 50018f08a03efffb39e21c2fd692b8c7c2efc3de | SourceUnitDiagnosticException has unit identity and detail; OwnershipDiagnosticCode is a mapping candidate. Paired JSON diagnostics workflow is a benchmark, not a compiler JSONL test. |
| rs | 520acbd9d17067456a1cba768f4de6531f94b63b | src/lsp_diagnostics.rs, docs/lsp-diagnostics-v1.md: documented E_UNBOUND, Unicode scalar to UTF-16 conversion. Reuse typed compiler diagnostic rather than LSP text. |
| llvm | d6294214ce76051de70b9c5381b389df0b72a152 | Locate typed frontend errors and native CLI emission; physical receipt bitvectors are not compiler JSON evidence. |
| net | 679ae2665440c3dd4521f14c149a10b8222b6670 | Locate typed diagnostics and NativeAOT emission. |
| cranelift | b2a5afe3b68fa758f1eecec1ed1c934027a29cdf | tests/diagnostic_phase.rs distinguishes parser/literal errors from checked runtime traps. |
| wasm | edb167aca51944e832d596ef64f4a50a28c77e90 | scripts/field-lifetime-diagnostics.mjs and tests/receiver-slot-diagnostic.mjs are inspection candidates, not JSONL certification. |
| js | 71e7223844163bb630a075aea33b48ce2b55a6b7 | tests/scalar-diagnostic-compat.test.mjs checks legacy unresolved identifier text and separate IR errors. |
| forge | 5f9020629f7c3e6b96b58c6b64be7f7c89df8bf2 | tests/scalar_cli_diagnostics.cmake checks code plus byte offsets, exit 2, empty stdout and preservation of stale output. |
| wasmtime | d3378b056b9ea5d40aa47293136cdf49d189e704 | Locate guest trap versus compiler rejection boundary and host adapter. |

## Proposed common first slice

1. Pin paired source bytes for a valid scalar return and an otherwise identical unresolved identifier. A backend must accept the positive before its semantic rejection is considered.
2. Map existing codes only after inspecting their typed semantics (e.g. Rust E_UNBOUND is a candidate for ATTO-E-NAME-UNRESOLVED); do not infer from text.
3. Emit strict stderr JSONL with exact source byte range and subject. Record actual process exit/signal/timeout, stdout, before/after artifacts and exact executable/source/tree identity; unsupported is not a pass.
4. Run Unicode/CRLF and duplicate/malformed controls, then map to LSP separately. Run runtime error/span/loss cases with actual actors and independent export policy checks.
5. Host oracle, abstract formal model, native compiler, guest runtime and security receipts are separate gates. No backend may be marked verified from this inventory.

## Host-only evidence

For the parser/test blobs at commit 8d10582a5446116b5e7e383ced0b8c34dcbdb161: isolated V8 execution with explicit UTF-8, Buffer and test/assert shims returned 64 pass, 0 fail, including 768 range/subject and 864 admission combinations. Not native Node CI, not authenticated process evidence. The separate abstract SMT file diagnostic-admission-v1.smt2 (Git blob be4d455ce6006c66f545d9b5c47eb1ffee61d72b) was evaluated locally with libz3 4.13.3.0: UNSAT, UNSAT, UNSAT, SAT, UNSAT, UNSAT, SAT. These are contract-level checks, not parser or runtime refinement proofs.
