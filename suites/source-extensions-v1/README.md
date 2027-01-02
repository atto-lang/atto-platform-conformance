# Source extensions and package boundaries

[Module resolution in the language spec](https://github.com/atto-lang/atto-spec/blob/6c0d0d0c635c2bd10efd3206b806289c95d13928/spec/09-modules-and-aot.md)
defines the expected selection. A canonical importer can omit the suffix to select
`.atto`. If that file is missing, the import must fail even when a same-stem
`.ores` file exists. An explicit legacy import is a separate compatibility case.

Every command runs a fresh package. The checked-in guest imports a public
function returning 42. Generated legacy and out-of-root controls return 7 and 9.
A wrong selection therefore fails even if linking succeeds. The suite tries both
quote styles, same-stem siblings, missing sources, parent traversal and symlinks.
A local symlink may resolve to the original function or be denied by an explicit
no-symlinks policy. A symlink escaping the package must be denied.
The legacy control exists only in a temporary directory. No pinned fixture is read
or updated.

## Run on a Unix host

Run in this directory with Rust 1.70 or newer. Pass absolute paths to the
executables and any classpath entries. Use an outer timeout for each command
on CI. Compiler and runtime versions must be recorded alongside the results.

```sh
rustc --edition 2021 -Dwarnings --test matrix.rs -o /tmp/ext-controls
/tmp/ext-controls
rustc --edition 2021 -Dwarnings matrix.rs -o /tmp/ext-matrix
/tmp/ext-matrix --legacy forge "$FORGE"
/tmp/ext-matrix cranelift "$ATTOC_CRANELIFT"
/tmp/ext-matrix llvm "$LLVM_COMPILER"
/tmp/ext-matrix rust "$RUST_COMPILER"
/tmp/ext-matrix js "$JS_COMPILER_MJS"
/tmp/ext-matrix dotnet "$DOTNET" "$ORESNET_DLL" "$GUEST_MAIN_DLL"
/tmp/ext-matrix java "$JAVA_COMPILER_LAUNCHER"
/tmp/ext-matrix graal "$JAVA" --enable-native-access=ALL-UNNAMED -Dpolyglot.engine.WarnInterpreterOnly=false -cp "$CP" dev.oreslang.launcher.OresMain
```

Forge uses the opt-in project scalar interpreter and its legacy manifest.
Cranelift uses the run command. Rust compiles standalone files to Wasm.
JavaScript emits an ES module. Both execute under Node. LLVM emits IR and
uses Clang for linking. The .NET adapter uses the compiler repo's GuestMain
host with `--print-result`. Java launchers must return the guest integer as their
process exit code. An unimplemented import, tool failure, signal or unrelated
diagnostic cannot earn a negative-case pass. Missing executables and filesystem
setup failures produce `NOT_EXECUTED` and fail the command.

The hosted workflow pins [Forge #1382](https://github.com/atto-lang/atto-source.forge/pull/1382)
for all 12 cases. It runs 11 canonical cases with
[Cranelift #1457](https://github.com/atto-lang/atto-source.cranelift/pull/1457),
[Rust](https://github.com/atto-lang/atto-source.rs/commit/a7e22230fd8578b5c8839e6e414c00593e9a0b9a)
and [Graal](https://github.com/atto-lang/atto-source.graal/commit/fb4aed409ec4ff7cd3cabedc78f031673da0ddc6).
Pass `--legacy` only to add the explicit legacy case
for a compiler configured to allow it. All other adapters run the same 11
canonical cases. Only results from a backend actually run count for that backend.
These are linked scalar tests. They do not certify AOT support, cross-module
macros, file identity in compiler caches or the full language.
