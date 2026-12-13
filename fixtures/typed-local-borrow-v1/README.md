# Typed local shared loan v1

Target contract: atto-lang/atto-spec#743. The ordinary type annotation names the referent; `borrow!` initializes a lexical shared loan. These fixtures are candidate cross-backend requirements, NOT_EXECUTED until a backend records exact source/compiler identity, actual guest result or semantic ownership/type rejection (no artifact). A parse error, unsupported syntax, or host-only model is not a semantic rejection pass. The legacy fixture is for the versioned compatibility profile. No mutable/rebindable inference is claimed.

| Fixture | Expected |
| --- | --- |
| pass/canonical.atto | Guest exit 42 |
| pass/legacy.atto | Same guest exit 42 |
| fail/owned-return.atto | Reject owned escape |
| fail/wrong-referent.atto | Reject nominal mismatch |
| fail/shared-write.atto | Reject mutation through shared loan |

## Reference-model checks (not guest qualification)

Run `node formal/typed-local-loan-cleanup-bounded-v1.js` from the repository root. The finite reachable-state model uses three receipt slots, two lexical scopes, a two-reader counter ceiling and two issuance generations per slot. It checks exact receipt admission, scope-local release on continue/break/return/exception/cancellation, owner move exclusion, generation exhaustion and reader-count correspondence. The executed model explores 306 states and 7,956 transitions (3,879 accepted, 4,077 denied), with zero oracle violations; each of five deliberately weakened rules is detected. This is an abstract shared-loan model; it does not establish compiler control-flow cleanup insertion, nested reborrow semantics, arbitrary generation widths, concurrent linearizability, or guest execution. The existing SMT-LIB invariant is a separate abstract model.
