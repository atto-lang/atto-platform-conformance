# Actor recovery across two commit boundaries

One serial Ledger receives three messages in order. Message 1 adds 10,
awaits an immediately ready function, adds 100 and fails. Message 2 must
see 10. It adds 20, awaits a timer, adds 200 and fails. The final message
must see 30. Check the exact line order, both restart reasons and exit 0.
A lost queued message, a missing commit, replay of a failed step or an
extra restart changes the transcript. This fixture does not cover disk
persistence or an entire supervisor tree.

## Run on an isolated compiler checkout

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

OpenJDK 27.0.1 selected the interpreter-only Truffle runtime. The JIT,
hybrid image and direct Native Image profiles remain unverified.
These observations grant no hosted execution or release credit.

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

```sh
mkdir -p target/otp
erlc -Werror -o target/otp src/test/erlang/supervisor_retirement_tests.erl
erl +S 3:3 -noshell -pa target/otp -eval 'supervisor_retirement_tests:bench_sustained(), halt().'
mvn -B -ntp -Dores.runtime.carriers=native -DargLine=-XX:ActiveProcessorCount=3 \
  -Dtheatre.sustained=true '-Dtest=TheatreRecoveryTest#repeatedCrashToFirstUsefulReplies' surefire:test
```
