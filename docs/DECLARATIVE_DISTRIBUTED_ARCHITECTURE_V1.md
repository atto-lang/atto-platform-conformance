# Declarative distributed architecture v1 — conformance plan

**PROPOSED / NOT RATIFIED. Every backend and case starts NOT_EXECUTED.** Companion: [atto-spec #764](https://github.com/atto-lang/atto-spec/pull/764), research [#708](https://github.com/atto-lang/atto-spec/issues/708).

[36 paired target cases](../contracts/declarative-distributed-architecture-v1.json) cover graph safety, typed linking, trust boundaries, deployment refinement, transport failures, ownership, ordering, bounded resources, protocol states, upgrade compatibility, two-tree GitOps planning and evidence integrity. They extend Theater conformance and existing workspace/actor-upgrade contracts, not a replacement suite.

## Host oracle (non-promoting)

Run `node --test tests/declarative-distributed-architecture-v1.test.mjs`. The reference checks registry structure, sorted graph canonicalization (not the final signed encoding), deterministic BFS shortest witnesses, cycle handling, required-gateway bypass, unknown/duplicate IDs and endpoints. It compares BFS with independent transitive closure over all 4096 loop-free directed graphs on four labeled vertices (65536 ordered source/target queries; reflexive reachability included). It is finite reference-model testing, not universal proof, typed IR validation, protocol verification, real guest execution or backend parity. Authoring JS runtime ran the seven check groups against the committed registry; exact-head Node/hosted CI is not yet verified.

## Execution design

- M0: grammar-neutral graph model, canonical encoding golden vectors once approved, independent solver/checker for claims. Verify graph extraction from compiler HIR/MIR, not only hand-authored graphs. Include conservative delegation/broker/dynamic-envelope edges. Unknown authority fails closed.
- M1: a real gateway/order/payment/analytics .atto application with equivalent local and separate-process deployments; start with qualified adapters whose delivery, durability and ordering contracts match. Exercise valid route and forbidden transitive route; inspect actual guest messages and authorization. Fault harness uses explicit virtual time where possible, bounded retries/queues, deterministic seeds, and a real process boundary for transport tests.
- M2: link independently built artifacts (start Java and LLVM where qualified), test directional schema and protocol versions, actual binary digest substitution, trust domains and stale epoch. Add all applicable profiles; restricted targets reject unsupported operations with specific diagnostics. No syntax-only rejection counts for semantic negatives; pair with same-feature positive.
- M3: model partitions, duplicate/reorder, backpressure, restart and upgrades using explicit fairness/queue bounds; compare model traces with runtime. Reuse existing workspace planner and actor-only upgrade API; plan and retirement do not grant deployment permission.
- M4: external cluster adapter only after local/split execution; verify actual observed rollout and cleanup, not merely YAML generation.

## Evidence receipt contract (candidate)

Each case/target/positive-or-negative receipt must pin exact source commit AND tree, fixture digest, compiler source and binary digest, runtime/provider/toolchain/target and profile, semantic/IR version, architecture and deployment digests, artifact identities, run/job IDs and actual executed steps, named scenario, exit/result/diagnostic and raw trace digest. An independent verifier authenticates the evidence; self-asserted JSON is insufficient. Distributed cases additionally identify each process/artifact, transport, injected fault schedule and observed outcomes; ensure child processes and ports are cleaned up. Bounded-model receipts state model hash, checker version, bounds, assumptions and counterexample or finite result, not universal theorem. Distinguish host-model, static, link, guest, distributed and bounded-model evidence. Unsupported is not PASS; missing/zero-step CI is NOT_EXECUTED. Do not update backend status until independently verified actual applicable guest evidence exists.

## Open items

Actual .atto fixtures await grammar and transport review in #764; placeholder syntax is not a test. Full IR and wire format, runtime adapters, solver obligations, evidence verifier integration and cross-backend execution remain outstanding. No deployment or source export is authorized by this draft.
