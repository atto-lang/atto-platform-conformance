# Shared StringBuilder guest fixtures

Source candidate [atto-common-source #547](https://github.com/atto-lang/atto-common-source/pull/547)
at 3fe590daed7a632961bd2fdc5f5ef27918feff01. The growth fixture embeds the
unchanged stdlib/core/string_growth.atto followed by a test entry point.
The three imported builder fixtures require ordinary compiler admission of alloc/string_builder.
Do not substitute a mock module, translated host class or custom parser.

| Guest | Required evidence |
| --- | --- |
| growth | Return i64 42 from 14 scalar checks. No builder or allocator coverage. |
| core-imports | Run the pinned compiler-owned string_growth, byte_bounds and unicode units. Check exact and geometric growth, integer boundaries, emoji encoding and invalid input, returning 42. |
| inline-receiver | Execute a seven-byte ASCII class using checked mutable methods. Reject the eighth byte without changing state, clear, reuse and return 42. No shared builder import. |
| builder | Return i64 42 after bounded Unicode appends, clear, decimal output and shrinking. |
| after-move | Reject the final read of b after take! with a use-after-move diagnostic and no artifact. |
| shared-write | Reject append inside mutate through a shared loan and emit no artifact. |

Use the same sources for Rust, LLVM, Cranelift and other admitted profiles.
Imports, syntax and missing-target errors never satisfy the ownership tests.
Record exact target, source and compiler revisions, artifact hash, exit status,
diagnostic identity and span, executed steps and AOT mode separately.

## Local Rust browser probe

From the repository root with a trusted compiler, Node and a fresh output path:

```sh
rustc --edition=2021 -D warnings tests/string_builder_wasm.rs -o /tmp/string-builder-probe
/tmp/string-builder-probe "$ATTOC" "$COMMON/stdlib/core/string_growth.atto" "$NEW_OUTPUT"
```

A nonzero result is expected until all cases are supported and rejection
diagnostics are qualified. The probe leaves negative diagnostics for review
and never awards ownership parity based solely on compiler exit status.

Local observation on atto-source.rs 026739474d0702d55b02b9772f8b13a7c7b461b0
built with rustc and run on Node 24.24.0: growth returned 42. Wasm SHA-256
was f3df317958c9badd1dc5bfa3f7ca85572f8c0859e45af066c6785751ad135e83.
The three original class fixtures stopped at E_UNSUPPORTED on line 1.
No ownership claim, sealed AOT certification or CI receipt follows from this
local run. The following native checks are independent of that run.

## LLVM native observation

At atto-source.llvm cab0886229e65f31d9d720c591540c647e24515e, build
the locked atto-llvm binary and invoke it on each input with
`atto-llvm INPUT.atto -o OUTPUT.ll --emit-llvm`. The growth IR had SHA-256
700ab8b62ed9918050217482882674fca2bdc5214520ca43e0b02f65d1f98903.
The local run verified that IR with LLVM 19, used its native x86-64
target machine to emit a PIC object at optimization level zero, then
linked with cc. The resulting executable exited 42. The three class cases
returned E_NATIVE_IMPORT_UNSUPPORTED. This exercises the scalar bootstrap
only. The standard clang driver was unavailable in this environment.

## Cranelift diagnostic observation

At atto-source.cranelift a868be2efd6c2417f65eab93c2e9d3e47e3bea7e the local
locked build of cranelift-codegen 0.137.0 ended in SIGKILL twice, including
a single-job build without debug info. A separate diagnostic harness called
frontend::parse with only the unrelated scalar_library codegen module
declaration omitted from a scratch copy. It reported an unexpected token at
byte 164 for growth and E_LIBRARY_PROFILE_UNSUPPORTED for the three class
fixtures. This omitted CLI dispatch and cannot establish compiler behavior.
Cranelift guest status remains NOT_EXECUTED. Other targets are unverified.

## Rust recovery and compiler-owned imports

Local locked attoc build of [atto-source.rs #2386](https://github.com/atto-lang/atto-source.rs/pull/2386)
at 23ec381c2d7e9a0e65aba992251213652622b257 on top of recovery #2367.
The growth and core-imports guests each returned i64 42 with no Wasm imports
and zero panic code. The second guest exercises actual embedded library
resolution. No shared implementation body is copied into that guest.

| Artifact | SHA-256 |
| --- | --- |
| growth.wasm | 45d9c744bbe1c85a6c9aa485c2b89c675c126215652cc484910cacd7b20ec64a |
| core-imports.wasm | f87084fa8494a0cd86c4d0f17661dd3d696cf646649354c49c1725e0319cb69d |

The three class imports failed at 1:1 with E_IMPORT before class resolution.
The probe returned 1 and reported IMPORT_BLOCKED. No ownership rejection
was credited. The earlier LLVM and Cranelift observations predate core-imports.

## Inline receiver control

At atto-source.rs 920a9ae4a9ab97f23b9f9d1659f098a159405034, the local locked attoc build
compiled inline-receiver.atto to Wasm with SHA-256
d405c4ded425f814356f4d757275330434c7b32f501732e1974e40bca19fce8b.
The fixture returned 42 with zero panic code, as did growth and core-imports.
The compiler regression tests/mutable_receiver_leaf.rs also exercised ten
expected rejections, including moved, read-only and borrowed receivers.
The control isolates scalar mutation and capacity checks. The three actual
StringBuilder fixtures still stopped at E_IMPORT. Overall probe exit was 1.
