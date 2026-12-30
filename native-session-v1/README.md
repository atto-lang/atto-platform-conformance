# Scoped native session conformance

This suite qualifies the hosted Linux archive-session-v1 preview only. It checks
the opt-in native route separately from ordinary imports. Use private trusted
builds and a temporary filesystem that permits executable files and O_TMPFILE.
Never pass native host permissions to a tenant.

## Run

Use Node 22 or newer, C++20, a C17 toolchain, llc with
opaque pointers, Linux x86-64, SQLite and zstd. Build atto-native-deps-abi.c
with make persistent and atto-package.rs with cargo build --release --locked.
Use the same approved ABI artifact and manager for all targets.

In atto-source.llvm and atto-source.forge make a local driver symlink at the
repository root to the respective full compiler. For focused tests only, the
following commands produce standalone entry points. Record which mode was used.

```sh
(cd "$LLVM" && c++ -std=c++17 -Isrc/main/cpp native-deps/driver-test.cpp -o driver)
(cd "$FORGE" && c++ -std=c++20 -I. tests/native_dependency_driver.cpp -o driver)
(cd "$C" && ATTO_LLVM_ROOT="$LLVM" cargo build --locked --features native-session-v1 && ln -s target/debug/attoc-c driver)
node check.mjs "$JS" "$LLVM" "$FORGE" "$ABI" "$MANAGER" "$C"
```

Set LLC to an absolute path when llc is outside PATH. Omit the final C
directory for a focused three-backend run. The suite builds the actual emitted
LLVM IR, assembly and C11 code and links them to the same Linux launcher.
It compares 2801 bounded lifetime traces against the JS lowering using both
C++ parser headers. Those headers share implementation, and the C backend
uses a digest-pinned copy of the LLVM header. These are not independent proofs.
Run the JS native-dependent.test.mjs as well for an independent state model.

Each measured target must reject invalid lifetimes and tenant grants, and
pass the repeated statement, reprepare and scalar return scenarios. The
harness writes empty, binary and 1 MiB payloads through each backend, then
reopens each row in a fresh helper and compares all bytes. A missing grant
must fail before the database appears. Only successful runs emit the coverage
summary. Failures or timeouts are not a pass.

## Coverage policy

targets.json is a discovery snapshot of 22 atto-source.* repositories.
Its baseline fields identify the initial repository inventory, not tested
artifacts. A null adapter means this suite lacks an integration, not that
the backend is incapable of the feature. A scoped pass does not imply
family-wide parity. Set ATTO_REQUIRE_ALL=1 to fail if any repository lacks
execution. For a new hosted target, add an actual compiler/emitter adapter
and run the same positive and negative cases. A restricted target requires
separate denial evidence and an explicit applicability decision. Never give
a restricted runtime native access to inflate parity counts.
