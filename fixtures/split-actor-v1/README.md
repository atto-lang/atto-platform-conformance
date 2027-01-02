# Serial actor restart across Java and Graal

The same guest queues 2, 5, 7 and 11. Each turn adds its input before an await
and 100 after it. Input 5 throws after both writes. Its first write survives and
its second rolls back. The two queued turns must then report 214 and 325.
A lost pre-await write would end at 320. Keeping both would produce 425.
The root returns immediately, so a successful exit alone cannot satisfy this test.

Run the checker from a clean Linux x86-64 checkout of the indicated compiler.
It rebuilds Maven's target directory. Use JDK 25, Maven and a C toolchain.
For Native Image and the optimizing runtime use Oracle GraalVM 25.3.4.1.
Set CHECK to the absolute path to this directory's check.sh.

| Compiler | Command | Evidence |
| --- | --- | --- |
| atto-source.java | `bash "$CHECK" java-jvm` | ActorProgramAotCli, JAR of emitted classes on the runtime classpath, JVM interpreter, class loading log |
| atto-source.java | `bash "$CHECK" java-native-image` | Same compiler, native executable built with fallback disabled |
| atto-source.graal | `bash "$CHECK" graal-truffle` | OresMain with the interpreter runtime and its default call target |
| atto-source.graal | `bash "$CHECK" graal-optimizing` | Truffle with the optimizing runtime and its optimized call target class loaded |

Each lane requires rejection of a String sent to the int mailbox and three
separate executions with exact output and exactly one restart report per run.
Both Java paths remove the guest source before execution. The JAR needs runtime
classes and the native thread library. Graal runtime selection alone gives no
evidence that this short handler reached a JIT compilation threshold.

This is ordinary serial actor state. Durable receive transactions, external
delivery, and backend-wide qualification require separate tests.
