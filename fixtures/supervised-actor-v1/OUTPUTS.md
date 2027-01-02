# Supervised actor output checks

Run `sh check-outputs.sh /absolute/path/to/adapter` with an executable that accepts
one absolute Atto path. The six cases check exit status and exact stdout bytes.
Each line records the filename, source SHA-256 and result. Compare the lines
across runners. The fourth case changes the calculation. The final two cases
change the serial mode or the value passed through two actor mailboxes. A
constant-return adapter will fail even though the three original guests print 42.

From a clean atto-source.graal checkout on Linux with JDK 25 and Maven, set
`suite` to this fixture directory and run

```sh
mvn -B -ntp -DskipTests clean compile dependency:build-classpath -Dmdep.outputFile=target/supervised-classpath.txt
sh "$suite/check-outputs.sh" "$suite/graal-output.sh"
```

This invokes the Truffle CLI. The atto-source.java adapter in
`tools/supervised/run.sh` has a separate, restricted static source emitter.
Record these two runs separately. Use the split-actor-v1 suite for direct
ActorProgramAotCli and Native Image coverage.

This check leaves diagnostic formats and scheduler instrumentation to the
individual runtime suites. Keep running check.sh and the dedicated admission
tests wherever those contracts apply. These outputs alone establish no quota,
cancellation, timing or durability guarantees.
