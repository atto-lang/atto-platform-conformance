# Actor recovery across two commit boundaries

One serial Ledger receives three messages in order. Message 1 adds 10,
awaits an immediately ready function, adds 100 and fails. Message 2 must
see 10. It adds 20, awaits a timer, adds 200 and fails. The final message
must see 30. Check the exact line order, both restart reasons and exit 0.
A lost queued message, a missing commit, replay of a failed step or an
extra restart changes the transcript. This fixture does not cover disk
persistence or an entire supervisor tree.

All observations below use one source with SHA-256
`31396b488f449630ce143ff7f9dff1defaa782edad1e16455e2db177d57b6942`.
Changing the guest requires fresh execution evidence.

## Run on an isolated Java or Graal checkout

Use the same unmodified `ledger.atto` for both profiles. Choose the adapter
named after the repository. Copy the guest into the root and the matching
`SharedLedgerTest.java` into `src/test/java/dev/oreslang/runtime/` in a
disposable source snapshot. Run the existing compiler test runner there.

```sh
mvn -B -ntp -Dores.runtime.carriers=native -Dtest=SharedLedgerTest test
```

The Java adapter compiles the guest to classes, deletes the compiler input
and loads the generated class. It checks the class loader and rejects
generated references to evaluator nodes or a polyglot Context. The Graal
adapter runs the linked program in the VM and checks its actor diagnostics.
Record the engine tier separately. Choosing the server execution profile
does not establish JIT compilation.

## Local observations on macOS arm64

| Profile | Compiler revision | Result |
| --- | --- | --- |
| java/jvm | [aa01b8fc48](https://github.com/atto-lang/atto-source.java/commit/aa01b8fc4849694cf1c2360a3ad9f0ae6da8f990) | 10, 30 and two ordered restarts |
| graal/truffle | [de69c2607](https://github.com/atto-lang/atto-source.graal/commit/de69c2607f3ce6034ae35cd602cad2bfef905fea) | 10, 30 and two ordered restarts |
| rs/native, opt-in Cranelift | [a5d8188ca](https://github.com/atto-lang/atto-source.rs/commit/a5d8188cac2154685a442c67a5d89ac3c07035d4) | 10, 30 and two ordered restarts in a serial host with virtual time |
| llvm/native, nominal frontend | [75754424e](https://github.com/atto-lang/atto-source.llvm/commit/75754424ed4d40c58a5d26e4b3770a9d9980a7d8) | 10, 30 and two restarts on both one and four carriers |

OpenJDK 27.0.1 selected the interpreter-only Truffle runtime. The JIT,
hybrid image and direct Native Image profiles remain unverified.
These observations grant no hosted execution or release credit.

## Native reproduction

For Rust, set `LEDGER` to the absolute path of this guest. Follow the
[native recovery host instructions](https://github.com/atto-lang/atto-source.rs/blob/a5d8188cac2154685a442c67a5d89ac3c07035d4/native/tests/actor_receive/RECOVERY.md#reproduce-the-external-ledger-case).
The opt-in `--actor-recovery-v1` compiler emits a Cranelift object. A
trusted host checks the entire ordered event stream including two separate
commits, the restart reasons, three incarnations and one virtual millisecond.
The ordinary application compiler still requires its own supervisor shape.

For the independent LLVM compiler, set `LEDGER` as above. From its root
build the nominal compiler and link its output with the native actor runtime.
The default scalar frontend rejects the serial declaration.

```sh
out=$(mktemp -d)
cargo build --locked --manifest-path nominal-compiler/Cargo.toml --bin atto-llvm
nominal-compiler/target/debug/atto-llvm --emit-nominal-llvm-v1 "$LEDGER" -o "$out/ledger.ll"
clang -O2 -fPIC -Wno-override-module -c "$out/ledger.ll" -o "$out/ledger.o"
ATTO_ACTOR_BOUNDARY=1 bash scripts/build-native-source-cli.sh "$out/ledger.o" "$out/linked"
"$out/linked/native-cli" --carriers 1
"$out/linked/native-cli" --carriers 4
```

Both runs exit successfully and publish exactly two generic restart lines.
The [native regression test](https://github.com/atto-lang/atto-source.llvm/pull/3058)
also checks the private event stream. The failures map to the two distinct
throw sites on lines 10 and 17. Mail IDs 0, 1 and 2 run in incarnations
1, 2 and 3. The normal diagnostics keep the guest error payload private.

## Check which Graal code was optimized

A separate probe of [Graal 4e1323ba9](https://github.com/atto-lang/atto-source.graal/commit/4e1323ba94ad08ee3636befd8322aa710cdb18f7)
used LabsJDK 25 with matching JVMCI and compiler modules. A scalar guest
loop produced a Tier 2 event. The Theatre test passed after 50 warmups and
500 measured cycles with an empty compilation log under the same settings.
This limits what the timing results can establish. The trace must identify
the receive target and record entries into its compiled code.

To repeat, use a clean checkout with LabsJDK 25 selected and the Maven
dependencies available. Use a new directory so logs from previous runs
cannot be counted. Run in Bash.

```bash
out=$(mktemp -d)
mvn -B -ntp -o -Dores.runtime.carriers=native test-compile
jars=$(printf ':%s' "$HOME"/.m2/repository/org/graalvm/{compiler/compiler,compiler/options,sdk/collections,sdk/word,truffle/truffle-compiler}/25.3.4.1/*.jar)
vm="-XX:ActiveProcessorCount=3 -XX:+UnlockExperimentalVMOptions -XX:+EnableJVMCI --sun-misc-unsafe-memory-access=allow --enable-native-access=ALL-UNNAMED --upgrade-module-path=${jars#:}"
vm+=" -Dpolyglot.engine.TraceCompilation=true -Dpolyglot.engine.BackgroundCompilation=false -Dpolyglot.engine.MultiTier=false -Dpolyglot.engine.SingleTierCompilationThreshold=100 -Dpolyglot.engine.Compilation=true -Dpolyglot.engine.CompilerThreads=1 -Dpolyglot.engine.AllowExperimentalOptions=true"
mvn -B -ntp -o -Dores.runtime.carriers=native "-DargLine=$vm -Dpolyglot.log.file=$out/scalar.log" '-Dtest=ScalarLoopNodesTest#theSchedulerStillInterruptsALongLoop' surefire:test
mvn -B -ntp -o -Dores.runtime.carriers=native "-DargLine=$vm -Dpolyglot.log.file=$out/theatre.log" '-Dtest=TheatreRecoveryTest#repeatedCrashToFirstUsefulReplies' surefire:test
wc -c "$out/scalar.log" "$out/theatre.log"
```

## Separate sustained comparison

[Raw per-process percentiles](theatre-local.csv) come from the existing
[Theatre harness](https://github.com/atto-lang/atto-source.graal/blob/de69c2607f3ce6034ae35cd602cad2bfef905fea/src/test/java/dev/oreslang/runtime/TheatreRecoveryTest.java)
and [OTP harness](https://github.com/atto-lang/atto-source.graal/blob/de69c2607f3ce6034ae35cd602cad2bfef905fea/src/test/erlang/supervisor_retirement_tests.erl)
at the Graal revision above. The historical JVM log label is `java`.
The actual path here is Graal Truffle on the JVM. The direct Java
compiler did not participate in this timing comparison.

Run the following on that Graal checkout after test compilation. Use
fresh processes. The run order was OTP first, then Graal first, then OTP
first. Each process measured 80,000 steady requests and 3,000 recovery
cycles after warmup. Erlang/OTP 29 ran with three schedulers. The JVM
reported three active processors. The machine was heavily loaded with
unrelated work. The one-minute host load averages at the start of the
three pairs were 91.18, 89.05 and 81.87. Use these results to reproduce
the comparison and investigate variance. Release thresholds require a
dedicated runner with controlled CPU and memory.
The Theatre harness polls for replacement with `Thread.yield()` while
OTP receives a startup message. The recovery interval includes this
difference in how the host learns that a replacement is ready.

```sh
mkdir -p target/otp
erlc -Werror -o target/otp src/test/erlang/supervisor_retirement_tests.erl
erl +S 3:3 -noshell -pa target/otp -eval 'supervisor_retirement_tests:bench_sustained(), halt().'
mvn -B -ntp -Dores.runtime.carriers=native -DargLine=-XX:ActiveProcessorCount=3 \
  -Dtheatre.sustained=true '-Dtest=TheatreRecoveryTest#repeatedCrashToFirstUsefulReplies' surefire:test
```
