# Draft portable mailbox replay identity

Status: proposal and bounded host reference only. Not compiler or scheduler conformance.

A runtime-owned logical send identity must identify the originating logical actor, incarnation and send sequence. Bind it to the recipient mailbox identity and incarnation at admission. Local queue identifiers are implementation details: Rust/Cranelift currently preserve reservation serials; LLVM numbers successful publications. Neither raw serial equality nor payload equality establishes cross-backend identity. Local identifiers must be mapped using actual admission/commit events, never guessed from equal payloads or from the expected trace. Rollback must not publish a mapping. A replay adapter must reject unmapped, duplicate, stale or foreign identities and mismatched values before consuming a message. Actor/tenant authority and physical retirement remain independent runtime checks.

The reference explores all partial permutations of three reservations (including omitted/rolled-back reservations), two originating incarnations and two payload values with duplicates. A single receiver/mailbox is implicit in this finite model; cross-mailbox binding, concurrent mapping publication and bounded reclamation need separate implementation proofs. The model establishes equivalence of admission predicates under a correctly constructed mapping, not the correctness of any real runtime mapping implementation.

Expected result: 32 schedules, 396 receipt checks, 66 matches, 330 denials. Raw serial comparison differs in 44 deliveries; payload-only comparison incorrectly aliases 44 cases; dropping incarnation admits 66 stale cases.

Related: atto-source.rs #2030, atto-source.cranelift #1015, atto-source.llvm #2279 and #2280. No backend execution parity claim.
