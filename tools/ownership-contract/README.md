# JVM ownership replay

Run from the root of atto-platform-conformance. Use fresh, clean compiler checkouts and a matching GraalVM JDK 25 on PATH. Both builds require Maven and a C compiler. The launcher uses GNU timeout.

```sh
for src in ../atto-source.java ../atto-source.graal; do
  (cd "$src" && git submodule update --init --recursive &&
   mvn -B -ntp -Dmaven.test.skip=true clean package org.apache.maven.plugins:maven-dependency-plugin:3.7.0:build-classpath -Dmdep.outputFile=target/classpath.txt &&
   sh scripts/build-native-thread.sh) || exit 1
done
cargo test --locked --manifest-path tools/ownership-contract/Cargo.toml
cargo build --locked --manifest-path tools/ownership-contract/Cargo.toml
tools/ownership-contract/target/debug/ownership-contract java ../atto-source.java >java.json
tools/ownership-contract/target/debug/ownership-contract graal ../atto-source.graal >graal.json
```

Each invocation writes one JSON report and exits unsuccessfully on any mismatch. Java compiles each file with StaticNominalAotCli. A second JVM executes the generated main class with the generated output and runtime classes only. Graal runs OresMain on the JVM with the matching Truffle runtime and checks negative fixtures with --check. This establishes no Native Image or per-function JIT compilation result. The commit and tree identify the checkout. Rebuild after changing revisions because Git does not track target/.

## Baseline

The two [baseline reports](../../evidence/ownership-jvm/) used the original 30 fixtures from ac2f69a7ce14c53f7ee559532a2ef2d22cf580e6. Each report records the compiler revision, tree, toolchain, source blobs, execution status and first diagnostic. The historical native results remain separate.

| Backend | Revision | Matched | Outstanding |
| --- | --- | --- | --- |
| Graal guest | 36ba98be5 | 28/30 | Transfer across suspension and task creation |
| Java direct JVM classes | 7629810d7f | 20/30 | Same two cases, writable transferred parameters, local constructors and interface return widths |

Both conditional fixtures match on Graal. The historical task_outlives_its_caller fixture calls a suspending function from an ordinary function and assumes the call creates a Future. The [language decision](https://github.com/atto-lang/atto-spec/blob/main/decisions/2026-12-31-function-types-and-async.md) requires explicit task creation. Keep that distinction in mind when interpreting the original results.
