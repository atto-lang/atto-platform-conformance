# Draft portable mailbox replay identity

Status: proposal and bounded host reference only. Not compiler or scheduler conformance.

A runtime-owned logical send identity must identify the originating logical actor, incarnation and send sequence. Bind it to the recipient mailbox identity and incarnation at admission. Local queue identifiers are implementation details: Rust/Cranelift currently preserve reservation serials; LLVM numbers successful publications. Neither raw serial equality nor payload equality establishes cross-backend identity. Local identifiers must be mapped using actual admission/commit events, never guessed from equal payloads or from the expected trace. Rollback must not publish a mapping. A replay adapter must reject unmapped, duplicate, stale or foreign identities and mismatched values before consuming a message. Actor/tenant authority and physical retirement remain independent runtime checks.

The reference explores all partial permutations of three reservations (including omitted/rolled-back reservations), two originating incarnations and two payload values with duplicates. A single receiver/mailbox is implicit in this finite model; cross-mailbox binding, concurrent mapping publication and bounded reclamation need separate implementation proofs. The model establishes equivalence of admission predicates under a correctly constructed mapping, not the correctness of any real runtime mapping implementation.

Expected result: 32 schedules, 396 receipt checks, 66 matches, 330 denials. Raw serial comparison differs in 44 deliveries; payload-only comparison incorrectly aliases 44 cases; dropping incarnation admits 66 stale cases.

Related: atto-source.rs #2030, atto-source.cranelift #1015, atto-source.llvm #2279 and #2280. No backend execution parity claim.

## Receiver-scope negative controls

The supplemental `formal/portable-mailbox-replay-scopes.mjs` reference covers two senders, two sender incarnations, two send sequences, two receivers and two receiver incarnations, with deliberately identical payloads. Physical serials are reused across receiver scopes. It compares all 1,024 candidate/committed pairs (32 matches, 992 denials), rejects 32 changed payloads and 32 unmapped serial probes, and demonstrates 32 false admissions for each of five omitted identity fields. The model assumes correctly constructed mappings; it does not prove physical concurrent publication, authorization or any guest-runtime adapter.
