# Local actor API verification

The five JSON files record local tests of the commits named inside them.
The inputs and runner are pinned to 17289c6cdfaa881f1c2d7a94a4d3b174aedce93d.
Run `node --test test/actor-api-v1.test.mjs` to check the saved evidence.
To reproduce execution, follow the instructions in
[the fixture directory](../../fixtures/actor-api-v1/README.md).

Each target executed 14 positive programs and rejected 19 invalid programs.
LLVM and Cranelift used the same native runtime from the recorded LLVM tree.
Each native binary returned 42 at one, two and four carriers. Rust emitted
standalone WebAssembly executed by the Node host. The .NET build used SDK 10.
Java used JDK 25, incremental javac compilation of the changed sources and
Maven Surefire with ATTO_PRECOMPILED_JAVA=1. Leave that variable unset to
include a full Maven compilation. The Java test runner asserted exit 42 and
checked that invalid guests were refused.

The hashes identify local files and revisions. They do not attest to binary
provenance or replace required GitHub checks. The deadline guest covers
zero-budget rejection and a successful timed request. Only the Java runtime
test additionally forced late completion after cancellation and expiry.
Wasm checks monotonic time at the end of a synchronous turn and cannot
preempt that turn. The mailbox guest verifies immediate acceptance
and refusal after stop. Java additionally tested saturation, orderly sealing
and pending producers in ActorMailboxModelPropertyTest. These cases make no claim about remote or distributed actors.

Wasm drives local timers from get_done. The Node host parks between deadlines. The timer guests exercise delivery, replacement and cancellation.

The shared pipe_to_self guest delivers successful sleep completion. Java also tests failed futures, withdrawn delivery and retirement.

The watch guest exercises identity, independent cancellation and late observation on normal termination. Restart and fault reasons need additional proof.

The directory guest verifies declaration matching even for identical mailbox types. Initial Java runs hit the cold test timeout and the host stop deadline. After separating source stop requests from synchronous host retirement, the suite and a blocked-turn regression passed.

The behavior case selects two enum modes across three mailbox turns. Java additionally reran the concurrent mailbox test with explicit producer admission accounting.

The supervised child case checks startup, typed lookup and normal termination. Invalid programs include an undeclared child and a parenthesized policy.
