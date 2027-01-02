# Local supervised failure evidence

The five JSON files use fixture commit ce37f5f6139a90eb1b6b0cfdd0953dcf7daeb0b0.
Run the actor API runner with ATTO_SUPERVISOR_RECOVERY=1. See the
[fixture notes](../../fixtures/actor-api-v1/README.md#supervised-failure) for
per-target coverage. Verify the saved results with
`node --test test/actor-supervision-v1.test.mjs`.

Each receipt records Git trees and local test artifacts. The two native
compilers share the LLVM runtime and each uses one, two and four carriers.
Java uses precompiled classes and Maven Surefire. All native frontends and the shared runtime were rebuilt locally. Git trees identify the local checkouts. They do not
attest to build provenance or hosted CI.

All five targets run the same transient exhaustion, temporary failure, sibling independence and status arity fixtures. The native, Wasm and .NET cases also cover a sibling consuming the final restart before another child fails. Java uses a controlled clock for restart boundaries and a host assertion for sibling exhaustion. These tests do not prove nested or group recovery.
