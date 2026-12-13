# Typed local shared loan v1

Target contract: atto-lang/atto-spec#743. The ordinary type annotation names the referent; `borrow!` initializes a lexical shared loan. These fixtures are candidate cross-backend requirements, NOT_EXECUTED until a backend records exact source/compiler identity, actual guest result or semantic ownership/type rejection (no artifact). A parse error, unsupported syntax, or host-only model is not a semantic rejection pass. The legacy fixture is for the versioned compatibility profile. No mutable/rebindable inference is claimed.

| Fixture | Expected |
| --- | --- |
| pass/canonical.atto | Guest exit 42 |
| pass/legacy.atto | Same guest exit 42 |
| fail/owned-return.atto | Reject owned escape |
| fail/wrong-referent.atto | Reject nominal mismatch |
| fail/shared-write.atto | Reject mutation through shared loan |
