# Local supervised failure evidence

The five JSON files use fixture commit 7efc3f3224a32d60e76756f53bcbbce285e6f31b.
Run the actor API runner with ATTO_SUPERVISOR_RECOVERY=1. See the
[fixture notes](../../fixtures/actor-api-v1/README.md#supervised-failure) for
per-target coverage. Verify the saved results with
`node --test test/actor-supervision-v1.test.mjs`.

Each receipt records Git trees and local test artifacts. The two native
compilers share the LLVM runtime and each uses one, two and four carriers.
Java uses precompiled classes and Maven Surefire. The .NET frontend and
native compiler executables reuse the preceding startup builds where only
runtime code changed. Git trees identify the local checkouts. They do not
attest to build provenance or hosted CI.

The tests exercise a single direct supervised child. They do not establish
a shared multi-child budget, sibling recovery, nested trees or shutdown
ordering across all targets.
