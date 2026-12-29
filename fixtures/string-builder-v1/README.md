# Shared StringBuilder guest fixtures

Source candidate [atto-common-source #547](https://github.com/atto-lang/atto-common-source/pull/547)
at 3fe590daed7a632961bd2fdc5f5ef27918feff01. The growth fixture embeds the
unchanged stdlib/core/string_growth.atto followed by a test entry point.
The other fixtures require ordinary compiler admission of alloc/string_builder.
Do not substitute a mock module, translated host class or custom parser.

| Guest | Required evidence |
| --- | --- |
| growth | Return i64 42 from 14 scalar checks. No builder or allocator coverage. |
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
All three import-using fixtures stopped at E_UNSUPPORTED on line 1.
No ownership claim, sealed AOT certification or CI receipt follows from this
local run. Other backend executions remain unverified.
