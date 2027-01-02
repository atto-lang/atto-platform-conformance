# Three-backend scalar pilot

Use only trusted, locally built executables on a source-authorized runner. Run from an approved benchmark checkout; no private repository transfer is required or authorized by this document.

```sh
node --test benchmark/compiler/scalar-pilot.test.mjs
node benchmark/compiler/scalar-pilot.mjs java /absolute/path/to/verified/java-launcher
node benchmark/compiler/scalar-pilot.mjs rust-wasm /absolute/path/to/attoc
node benchmark/compiler/scalar-pilot.mjs llvm-native /absolute/path/to/atto-llvm
```

Rust CLI writes emitted Wasm to stdout; LLVM CLI uses source -o artifact; Java launcher accepts a source path and returns the guest result through process status. These interfaces follow the respective repository conformance scripts. Require all six cases for each backend. This is a positive scalar pilot, not general compiler conformance. Do not treat the local report as authenticated evidence; a trusted runner must independently bind source, toolchain and compiler tree.

The Java launcher timing includes compilation/runtime work, Rust timing includes Wasm emission and a separate Node process, and LLVM timing includes native linking and a separate executable. These phases are not comparable compilation measurements. No RSS, containment, negative compiler diagnostic, or controlled cgroup result is provided. No public performance claims.

Local host tests: 4 passed under Node 22; tested blobs 387b351a92e6d6642d50241bfa00a96704d5b5f5 and 7055ca00bc9a98e9ee37c37e3768650745c86099. Actual Atto execution remains NOT_EXECUTED.
