# Actor lifetime composition v1 (candidate)

Tasks 13–18, 22–24: compose existing isolated state-loan, mailbox, GPU-fence, supervisor and hot-upgrade models. This is a bounded abstract safety experiment, not a language-spec amendment, implementation or backend qualification.

Model: one recycled actor slot, two epochs, two code revisions, one mailbox ticket per revision, two CPU read lanes and one exclusive GPU write lane; one ticket per lane per revision. Atomic SC transitions; STOP drains already admitted mail, freezes admission, cannot be aborted. Upgrade is conservatively blocked until mailbox and physical loans drain. Exact (epoch, revision, lane) completion identity; cancel or uncertain device status does not release the loan. A matching completion is assumed to be authentic physical quiescence. Real runtime must establish that separately. No policy is selected for arbitrary device loss, forced termination, migration, fairness, multi-queue execution, repeated ticket reuse, or restart before cleanup.

Run: `node formal/actor-lifetime-composition-v1.mjs`.

Authoring execution: 1816 reachable states, 90800 action attempts including stuttering, 12 one-step mutation counterexamples from reachable baseline prefixes, 8 required reachability classes. CI and independent replay pending. No guest compiled or executed.

Follow-up: refine each abstract action to actual mailbox/heap/lease APIs; add two-actor, two-queue and multiple ticket instances, weak-memory publication, failure and cancellation paths; bind exact source/compiler/run receipts before parity promotion. Existing issues: atto-lang/atto-source.llvm#222, atto-lang/atto-source.rs#46, atto-lang/atto-spec#745.
