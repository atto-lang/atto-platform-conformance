# Direct instance calls

These inputs follow the [implicit receiver contract](https://github.com/atto-lang/atto-spec/blob/main/language/implicit-receiver-qualified-calls-v1.md). They come verbatim from [LLVM's compiler fixtures](https://github.com/atto-lang/atto-source.llvm/tree/87dee77095c314e830de5da1552402821c9552a4/tests/fixtures/implicit-self).

A local value shadows a method. An instance family shadows a file function even if only the file function has the requested arity. The collision case returns 42 through the method and would return 101 through the file function. Scoped locals must expire at block exit.

Run from the conformance root with fresh output paths, trusted compiler builds, Clang and Node.

```sh
rustc --edition 2021 tools/implicit-receiver-v1.rs -o receiver
./receiver llvm /path/to/oreslang-llvmc llvm-results
./receiver wasm /path/to/attoc wasm-results
```

Each run requires six real executions returning 42 and five compiler rejections with matching diagnostics and no emitted code. LLVM repeats execution at O0 and O2. The Wasm lane uses the Rust compiler and Node WebAssembly.

For the hosted Java subset, copy `adapters/java/ImplicitSelfDifferentialTest.java` into a fresh Java checkout under `src/test/java/dev/oreslang/`. In that checkout run the following with GraalVM 25.

```sh
mvn -B -ntp -Dores.runtime.carriers=native -Ddispatch.corpus=/absolute/path/to/fixtures/implicit-receiver-v1 -Dtest=ImplicitSelfDifferentialTest -DfailIfNoTests=true test
```

Java covers five positive and four negative fixtures. Both loop binder cases remain unverified there. Hosted execution does not establish Native Image parity. Report unsupported compiler profiles separately from failed tests and unexecuted targets. These cases do not qualify actor state, mutable receivers, virtual tables, or explicit package and import selectors.
