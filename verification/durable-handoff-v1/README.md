# Durable Counter native handoff

Run `./run.sh` on Linux x86-64 with absolute paths in `ATTO_JAVA_CP` (OresMain classpath), `ATTO_NET_COMPILER` (oresnet) and `ATTO_CRANELIFT_COMPILER` (orescranelift). The runner also needs Node, a C++20 compiler with UBSan, .NET 10 Native AOT prerequisites, a GraalVM JDK with native-image, Cargo and a C toolchain. Use a filesystem supporting SQLite WAL and process locking. Bound the job with a CI timeout.

All three emitters consume the same typed Counter in this directory. Existing replay tests check the golden descriptor and 1,280 transition vectors before exporting each executable to a fresh temporary directory. The Java emitter runs both JVM bytecode and a native image of the generated class. The handoff uses the native executable. It does not run the separate atto-source.graal compiler.

The Rust test broker owns one SQLite database per scenario. It stages a checked ATTOST01 snapshot, a receipt and an outbox row in one immediate transaction. The test kills a child broker before commit or immediately after commit before it can reply. A new connection inspects all three tables. Each target takes over by incrementing an epoch and retries the interrupted operation. Assertions cover rollback, replay of the original result, conflicting retries, invalid deltas, stale ownership, corrupt checkpoints and a subsequent successful update. The matrix includes six cross-compiler directions plus three same-compiler restarts at each cut.

This is a restricted transition ABI and a local reference broker. Only the compiler-generated guests calculate the next count. The test does not exercise production actor scheduling, network delivery, distributed consensus, durable storage rollback or power loss.
