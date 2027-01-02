# Ownership replay

## Standalone reference checker

Run this comparison separately from each compiler. Each compiler must keep
its own ownership analysis in the normal compilation pipeline. The standalone
result covers source diagnostics only. It supplies no guest execution result.

From a clean platform checkout with a clean sibling checkout of the checker,
run the following commands with Rust and GNU timeout available.

```sh
checker=../atto-borrow-checker.rs
cargo build --locked --manifest-path "$checker/Cargo.toml" --bin atto-borrow-check
cargo build --locked --manifest-path tools/ownership-contract/Cargo.toml --bin standalone
for version in v2 v3 escapes; do
  tools/ownership-contract/target/debug/standalone "$checker" \
    "$checker/target/debug/atto-borrow-check" "$version" > "../standalone-$version.json" || exit 1
done
```

The report includes the checker revision, tree, binary blob, contract blob
and raw error codes. The CLI's specific `E_OWNERSHIP_OPERATOR_IN_SIGNATURE`
maps to the platform's `E_SIGNATURE`. A different ownership error cannot
satisfy a case with a required diagnostic. Cases without a prescribed code
still require an ownership rejection. Warnings, missing paths, repeated files
and checker process failures cannot supply a pass.

Compare the independently produced reports with the same contract version.

```sh
tools/ownership-contract/target/debug/standalone compare ../standalone-v3.json java-v3.json
```

The release workflow builds [the reference checker](https://github.com/atto-lang/atto-borrow-checker.rs/pull/188)
in a separate job. It verifies all input file blobs, the contract blob,
admission or rejection, and the expected execution status for each backend.
Every compiler runs without the checker binary in its job. The reports are
compared only after the compiler has finished. The v3 snapshot comparison
is separate from the live replay of each pinned compiler.

## JVM ownership replay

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

## Expanded ownership contract

Version 2 exercises 116 cases. It reuses 29 v1 files and replaces the historical task case with an explicit task. It checks the returned value of each positive guest and requires the expected diagnostic for each rejection. A different parser error, missing binary or timeout fails the case. The suite covers the four permissions independently and includes both positive and negative paths for retention, control flow and interface calls.

Build the two binaries using the instructions above. Build each backend in a clean checkout first. The portable runner expects debug Rust binaries, GNU timeout, Node for Wasm, and absolute paths to the published .NET compiler and runtime directories. Cranelift also needs the LLVM runtime sources. For LLVM and Cranelift set CC and CLANG to clang-22 and CXX to clang++-22. A suspending main uses the runtime's build-native-source-cli.sh and returns its result through process exit. Synchronous native guests print their result and exit zero. From the conformance repository root run each backend independently.

```sh
bin=tools/ownership-contract/target/debug
"$bin/ownership-contract" java ../atto-source.java v2
"$bin/ownership-contract" graal ../atto-source.graal v2
"$bin/portable" llvm ../atto-source.llvm
"$bin/portable" cranelift ../atto-source.cranelift ../atto-source.llvm
"$bin/portable" net ../atto-source.net "$NET_COMPILER" "$NET_RUNTIME"
"$bin/portable" rs ../atto-source.rs
"$bin/portable" rs-browser ../atto-source.rs
```

The Rust nominal compiler and the browser compiler have separate entry points. The .NET runner checks managed execution. Native Spin HTTP probes are separate integration tests.

## Regression policy

The [matrix](../../evidence/ownership-v2/README.md) distinguishes baseline compiler builds and local trials. Each backend has a sorted list of existing mismatches under baseline/. CI checks each list against the corresponding report, contract and fixture blobs. Pull requests replay the pinned compilers and fail when a new case mismatches. A manual workflow dispatch requires every case to match. Use a new report when updating a compiler pin. Never treat a pre-existing mismatch as proof that an invalid declaration was rejected.

Intentional invalid signatures live under fail/ and their cases require rejection. The inventory test checks their error annotations and the expanded declaration matrix. The tests run each negative source independently so a failure in one file cannot hide a second issue.

## Strict release replay

Version 3 preserves the 116 original v2 cases in order and adds 84 distinct
sources. It requires 70 successful executions and 130 expected rejections.
The additional programs exercise forwarding across all nine combinations of
ownership-capable parameters, use after transfer, consecutive loans, cleanup,
loops, early returns, exceptions and invalid mixed modifiers in six signature
forms. The [release workflow](../../.github/workflows/ownership-release.yml)
checks the compiler tree and contract blob, requires 200 matches and has no
baseline exemptions. The browser profile stays in the separate v2 replay.

Use the exact commits in the workflow and the build commands above. The
pre-merge Graal run uses a disposable detached checkout at the Graal revision
and a full Java checkout containing the PR stack. Run
`bash tools/ownership-contract/integrate-graal.sh ../atto-source.java ../atto-source.graal`
before packaging Graal. This creates one local commit and checks its tree
against the recorded integration. It excludes the direct AOT width logic.
After the shared changes land in Graal, replace the trial with the verified
Graal merge revision and remove the integration step.

```sh
bin=tools/ownership-contract/target/debug
"$bin/ownership-contract" java ../atto-source.java v3 >java-v3.json
"$bin/ownership-contract" graal ../atto-source.graal v3 >graal-v3.json
"$bin/portable" llvm ../atto-source.llvm v3 >llvm-v3.json
"$bin/portable" cranelift ../atto-source.cranelift ../runtime v3 >cranelift-v3.json
"$bin/portable" net ../atto-source.net "$NET_COMPILER" "$NET_RUNTIME" v3 >net-v3.json
"$bin/portable" rs ../atto-source.rs v3 >rs-v3.json
```

Use the separate pinned LLVM runtime checkout for Cranelift. The nominal
Wasm host needs Node with WebAssembly JSPI support. The native CLI linker
has a 900-second limit and shares C++ runtime objects within one run. The
compiler and guest process deadlines remain unchanged.

### Per-compiler pull requests

The reusable workflow in `.github/workflows/compiler-ownership.yml` checks
the calling repository at its pull request head (or the triggering SHA for
a merge group or push). The compiler input is the caller. The contract,
runner and Cranelift runtime use explicit pins. Graal runs its own checked-in
sources here. The separate release replay remains the place for pre-sync
integration trials.

The caller grants read-only access and supplies one backend. A successful
run requires a clean checkout, matching compiler identity, all 200 required
case names, zero failures and the expected contract blob. Use a required
check only after confirming the emitted check name on a real pull request.
