# AttoLang full-AOT execution evidence v2 (candidate)

**Status:** structural, source-free classifier; not a release certificate or a compiler-backed test. Existing `.ores` paths and `ores_*` identifiers remain for compatibility.

## Motivation

Distinguish program-specific guest AOT from a Graal Native Image / .NET NativeAOT that merely packages a guest interpreter, from a Cranelift/LLVM relocatable object that is not linked, from a Wasmtime host without a closed guest module, and from optional JIT-only or hybrid operation.

`lib/aot-execution-evidence-v2.mjs` exports `classifyAotExecutionEvidence(receipt, trustedExpected)`. The caller supplies an independently read source commit/tree selector. New lane-specific callers must use `classifyAotExecutionEvidenceForBackend` with an exact `{sourceCommit, sourceTree, backend}` selector; legacy source-only callers remain non-promoting. A self-reported receipt cannot authenticate GitHub job steps, compiler provenance, toolchain identity, a real guest entrypoint, absence of JIT, independent approval, or release eligibility. **Every classification, including AOT_STRUCTURAL_REVIEW_REQUIRED, carries ok=false and releaseQualified=false. structurallyValid=true is informational and must not be treated as promotion.**

## Admission semantics

- full-aot: linked program-specific native guest executable (or closed guest Wasm module), compiled guest entrypoint and output, full verified-language closure as declared, interpreter/JIT/runtime guest compiler absent, executed JIT-disabled baseline.
- hybrid: same AOT requirements and a JIT-disabled baseline first. Optional optimization JIT may run in a separate mode. Requiring JIT for correctness fails.
- jit: JIT-only guest claims require observed runtime guest JIT execution, without claiming an AOT baseline, not merely a requested optimization tier; they remain JIT_ONLY_STRUCTURAL_REVIEW_REQUIRED and never count as AOT.
- NOT_EXECUTED and UNSUPPORTED are non-promoting and require all nine semantic closure flags false (absence of proof, not proof of absence). All-zero Git identities are refused. FAILED with zero steps is malformed; zero-step runner admission must be NOT_EXECUTED rather than a compiler failure.
- The closure flags are macro elimination, resolved imports, finite generics, closed actor handlers, emitted async continuations, static dispatch, effect checks, ownership checks, and absence of a runtime guest compiler.
- Trusted/untrusted source and actor isolation (none/shared/isolated/untrusted) are independent axes. Untrusted code may use explicitly governed JIT; trusted shared and isolated actor programs must be AOT-capable.

## Minimum independent backend proofs

| Backend | AOT artifact and guest behavior | False proof to reject | Separate memory verification |
| --- | --- | --- | --- |
| Java/GraalVM | Native Image with program-specific compiled guest handlers, functions and continuations | Native Image of Truffle guest interpreter alone | GC roots, real off-heap actor arenas |
| LLVM | typed guest MIR -> linked native guest executable, exact guest entrypoint | LLVM object, OresVM host-only execution, ORC fallback | retirement fencing, arena lifecycle, sanitizers |
| .NET NativeAOT | linked program-specific guest native methods and actor code | NativeAOT host that interprets guest source | managed vs native allocations and deterministic drop |
| Wasm | closed compiled guest module instantiated and executed | Wasmtime host alone | linear-memory lifetime and isolate fencing |
| Cranelift | linked standalone guest executable | scalar JIT or unlinked object | native ownership and actor heap safety |
| Forge | linked program-specific native guest executable | tier request or interpreter only | actor-owned arenas, generation retirement, ownership |
| Rust | linked program-specific native guest executable | Rust-to-Wasm or native compiler binary alone | deterministic cleanup, ownership and actor allocations |

## Required promotion sequence

1. Independently retrieve exact source commit and full Git-tree identity, canonical guest fixture bytes and compiler/toolchain digest.
2. Execute actual compiler positives/negatives with nonzero GitHub job steps, check run attempt, runner, output and guest entrypoint. Negative tests include ownership/capability violation, unsupported actor handler lowering, unbounded specialization and source compiler fallback.
3. Hash the linked native executable or closed Wasm module, not only a host runtime or relocatable object; verify program-specific guest functions are in that image.
4. Run the **same program** with guest JIT/interpreter disabled. Confirm no runtime macro expansion/source eval is required. For hybrid, separately compare optimized JIT behavior to JIT-off AOT semantics.
5. Run independent memory/GC, actor quiescence, tenant isolation and realtime evidence before claiming those properties; AOT compilation alone proves none of them.
6. Authenticate GitHub job steps, hashes, build provenance and independent approval outside this untrusted JSON classifier. Do not mirror private source to another organization without explicitly approved private transfer.

## Local source-free test

    node --test tests/aot-execution-evidence-v2.test.mjs

The authored Node cases test structural classification and adversarial substitution only. They do **not** execute any AttoLang compiler or guest program. Existing v1 validator remains backward-compatible and unmodified.

## Reconciliation with legacy PR #406

This change preserves the legacy strict backend-lane entrypoint, nonzero Git IDs, unexecuted closure constraints and JIT-only baseline exclusion while extending the independent lanes to native Rust. The associated three regression suites are carried forward; the remaining unrelated policy/documentation changes in #406 require separate review.
