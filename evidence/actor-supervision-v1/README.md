# Local supervised failure evidence

The five JSON files use fixture commit 004f237b1803b95eb809d377cac808f9290da903.
Run the actor API runner with ATTO_SUPERVISOR_RECOVERY=1. See the
[fixture notes](../../fixtures/actor-api-v1/README.md#supervised-failure) for
per-target coverage. Verify the saved results with
`node --test test/actor-supervision-v1.test.mjs`.

Each receipt records Git trees and local test artifacts. The two native
compilers share the LLVM runtime and each uses one, two and four carriers.
Java uses precompiled classes and Maven Surefire. The first combined run timed out in applicationErrorRemainsInsideSuccessfulTransportResult after its 20-second limit. All 31 supervisor tests passed on that attempt. The recorded combined rerun passed with unchanged timeouts. All native frontends and the shared runtime were rebuilt locally. Git trees identify the local checkouts. They do not
attest to build provenance or hosted CI.

All five targets run the same transient exhaustion, temporary failure, sibling independence and status arity fixtures. The native, Wasm and .NET cases also cover a sibling consuming the final restart before another child fails. Java uses a controlled clock for restart boundaries and a host assertion for sibling exhaustion. Group and suffix programs verify affected incarnations or replacement references, delivery and exhaustion. Unverified cases include nested recovery, simultaneous failures and ordering of asynchronous start hooks.
