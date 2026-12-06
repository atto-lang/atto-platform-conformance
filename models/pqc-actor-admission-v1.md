# Candidate post-quantum remote actor admission, v1

This is a design proposal and finite reference, not a transport implementation or certification. Coordinate with atto-spec#546 and atto-rpc#10: remote application ingress is receive-only.

* Require an explicitly recognized effective policy. Hybrid requires both classical and PQ key establishment and peer authentication; post_quantum requires PQ key establishment and authentication. No automatic fallback. The final suite definitions and provider availability must be qualified before setting defaults.
* Require an approved provider, authenticated transcript and peer binding, valid scoped capability, exact actor target and current generation, receive-only operation, current policy epoch, fresh request and disabled early data.
* Evidence is verified internally, not accepted as peer assertions. Check authority and freshness at atomic admission; revocation, rotation and generation change must invalidate stale evidence. An unsupported backend fails closed.
* Local in-process calls need not pay remote transport costs; they retain ordinary ownership and authority checks.
* No new cryptographic construction. Use qualified standardized providers; establish interoperability, known-answer tests, key handling, side-channel and entropy evidence separately.

Run `node models/pqc-actor-admission-v1.mjs` for a finite Boolean projection: 49,152 profile/evidence combinations, 5 accepts, 49,147 rejects, 98 malformed evidence checks and 14 omitted-guard mutation controls. This checks a predicate, not the implementation of any evidence producer or a temporal revocation proof. Next require actual backend admission adapters, a transition-system proof covering revocation/replay and concurrency, and provider interoperability tests.

Parity targets: Java/JVM and Native Image, LLVM, Forge, .NET Native AOT, Rust, JS, WASM, Cranelift, Wasmtime; HDL/embedded require explicit supported-profile evidence. Mark each unqualified until actual backend execution; reference replay alone does not establish parity.

## Independent provider qualification (bounded synthetic model)

Run `node models/pqc-provider-qualification-v1.mjs`. The independent positive table checks 6,144 combinations (6 accepted, 6,138 denied), twelve malformed trusted-fact denials, two additional classical-only policy controls, and ten omitted-guard mutations. Target, provider, version, build, negotiated key establishment and independently verified authentication must match the local qualification registry; authenticated receipt and peer identity are separate required facts. Synthetic target/provider identifiers deliberately make no claim of real support. No protocol proof, provider certificate validation, cryptographic vector execution or compiler refinement follows. Align with atto-spec#549; each backend must independently qualify actual providers and run guest tests.
