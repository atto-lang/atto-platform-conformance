# Conformance targets for incremental invariant maintenance

Draft target, NOT_EXECUTED. Authored with OpenAI ChatGPT. Depends on [atto-spec #1093](https://github.com/atto-lang/atto-spec/pull/1093) and [atto-roadmap #5](https://github.com/atto-lang/atto-roadmap/pull/5). Coordinate with [derived actor state #1074](https://github.com/atto-lang/atto-spec/pull/1074) and [invariant-driven computing #3](https://github.com/atto-lang/atto-roadmap/pull/3); no competing normative semantics.

All cases NOT_EXECUTED. IIM-C01 empty collection concurrent overlapping inserts at most one commits; C02 adjacent ranges/different keys both succeed; C03 signed insert/delete/update matches full recomputation; C04 batch net effects and self-join multiplicity; C05 rejection leaves base/index/view unchanged; C06 concurrent phantom validation; C07 delayed expiration and confirm race; C08 durable crash/replay and stale epoch; C09 branch merge conflict; C10 lossy index exact recheck; C11 cancellation and reclamation; C12 single/multithread guest equivalence. Require positive/negative .atto fixtures after grammar approval, Rust reference oracle, exact-head stepful guest evidence for each Tier-1 backend. No host-only parity claim.

## Host differential experiment

Use the sibling atto-common-source checkout at [the tested source revision](https://github.com/atto-lang/atto-common-source/commit/7f87170c1488cb23ba8b093ef7caaed5ab836728). Run from the conformance root.

```sh
rustc --edition 2021 --crate-type lib ../atto-common-source/tools/iim/iim.rs -o /tmp/libiim.rlib
rustc --edition 2021 --test tools/iim/differential.rs --extern iim=/tmp/libiim.rlib -o /tmp/differential
/tmp/differential
```

The independent oracle enumerates occupied integer days for every active row in each proposed snapshot. Compare accept/reject decisions, rows and versions over 10,000 seeded batches. On rejection compare the entire snapshot including indexes. This exercises the host subset of C02–C05 and deadline crossings. All guest targets remain NOT_EXECUTED.
