# Scalar callable execution comparison

The shared set has 252 positive programs and 12 negative controls. It reuses
all 228 generated masks in ../callable-virtual-v1/slot_matrix.py and adds
direct calls, local references, combined direct and aliased calls, nullary
invocation, arity, and returned lambdas. Both runner paths take the same
source bytes. Run from this directory with Node 24 and Python 3.

```sh
node run.mjs js "$JS_ROOT/src/program-v2.mjs"
node run.mjs rust "$RUST_ROOT/target/debug/attoc-rust"
node run.mjs rust-opt "$RUST_ROOT/target/debug/attoc-rust"
```

Append `virtual` to each command to run the separate 356-case suite
(316 executions and 40 rejection controls). The runner validates source
hashes and inventory through the sibling corpus checker. The suites
overlap on the 228 mask cases. Report them separately.

Build attoc-rust with cargo build on a supported native Linux x86-64 host.
Use trusted checkouts in a disposable environment. Each native case gets
a fresh directory. Require compilation, process success and exactly eight
signed little-endian result bytes. The JS path executes the generated ES
module and compares a BigInt, including negative values. A rejection only
checks acceptance versus rejection. It does not establish diagnostic
equivalence. A compiler crash, timeout or guest trap fails the run.

## Coverage boundary

Only atto-source.js and atto-source.rust have adapters here. These are
distinct from atto-source.rs and atto-source.wasmtime. Other source
repositories discovered in the inventory below are untested by this
runner. Some are specialized targets. Applicability must be established
before qualification. Absence of an adapter is not evidence of rejection.

- atto-lang/atto-source.atto
- atto-lang/atto-source.c
- atto-lang/atto-source.compcert
- atto-lang/atto-source.cranelift
- atto-lang/atto-source.forge
- atto-lang/atto-source.gcc
- atto-lang/atto-source.haskell
- atto-lang/atto-source.hdl
- atto-lang/atto-source.java
- atto-lang/atto-source.lean
- atto-lang/atto-source.llvm
- atto-lang/atto-source.mini
- atto-lang/atto-source.mlir
- atto-lang/atto-source.net
- atto-lang/atto-source.ocaml
- atto-lang/atto-source.qbe
- atto-lang/atto-source.realtime
- atto-lang/atto-source.rs
- atto-lang/atto-source.wasmtime
- atto-lang/atto-source.zig

This comparison does not qualify scheduled waits, actor isolation or resource retirement. Keep the
callable-lifecycle-v1 matrix separate and require both scheduling modes
there. Do not convert unsupported programs into passing negative tests.

## Annotated forwarding

Use the same commands with a final `forwarding` argument to run the 15
pairs in ../callback-forwarding-v1. Each input is checked against its
export digest. Positive cases must execute and return the expected integer.
Negative cases must return the exact callback diagnostic. A generic
rejection fails. Rust must also leave the fresh artifact path absent.
JavaScript compilation must throw before returning a module.

This separate suite exercises closed unary targets and a literal scalar
entry argument. It does not qualify either scheduler mode or actor lifetimes.
