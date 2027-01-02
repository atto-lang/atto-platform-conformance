# Local supervised failure evidence

The five JSON files use fixture commit decd6c84ed6582fc08239ed23018cb0164092704.
Run the actor API runner with ATTO_SUPERVISOR_RECOVERY=1. See the
[fixture notes](../../fixtures/actor-api-v1/README.md#supervised-failure) for
per-target coverage. Verify the saved results with
`node --test test/actor-supervision-v1.test.mjs`.

Each receipt records Git trees and local test artifacts. The two native
compilers share the LLVM runtime and each uses one, two and four carriers.
Java uses precompiled classes and Maven Surefire. The native compiler executables reuse the preceding startup builds with
a rebuilt shared runtime. Git trees identify the local checkouts. They do not
attest to build provenance or hosted CI.

Two direct children share one restart under one_for_one. Java checks that
the second failure escalates to the root. The in-place profiles check the
second child's terminal failure. These tests do not establish parity for
group recovery, nested supervisors or shutdown ordering.
