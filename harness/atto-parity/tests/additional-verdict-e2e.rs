//! Exhaustive verdict-matrix tests: every (expected, actual) presence
//! combination, label round-trips, and the success predicate.
use atto_parity_core::{classify, compare, Verdict};

#[test]
fn full_presence_matrix() {
    let cases: [((Option<&str>, Option<&str>), Verdict); 9] = [
        ((None, None), Verdict::NotExecuted),
        ((Some(""), None), Verdict::Inconclusive),
        ((None, Some("")), Verdict::Inconclusive),
        ((Some(""), Some("")), Verdict::Passed),
        ((Some("a"), Some("a")), Verdict::Passed),
        ((Some("a"), Some("b")), Verdict::Failed),
        ((Some("a"), None), Verdict::Inconclusive),
        ((None, Some("a")), Verdict::Inconclusive),
        ((Some("a\nb"), Some("a\nb")), Verdict::Passed),
    ];
    for ((e, a), want) in cases {
        assert_eq!(classify(e, a), want, "classify({e:?}, {a:?})");
        assert_eq!(compare(e, a), want, "compare({e:?}, {a:?})");
    }
}

#[test]
fn labels_are_unique_and_stable() {
    let labels: Vec<&str> = [
        Verdict::Passed,
        Verdict::Failed,
        Verdict::Unsupported,
        Verdict::NotExecuted,
        Verdict::Inconclusive,
    ]
    .iter()
    .map(|v| v.as_str())
    .collect();
    let mut sorted = labels.clone();
    sorted.sort_unstable();
    sorted.dedup();
    assert_eq!(
        sorted.len(),
        5,
        "verdict labels must be distinct: {labels:?}"
    );
    assert_eq!(Verdict::Unsupported.as_str(), "UNSUPPORTED");
}

#[test]
fn only_passed_is_success_and_ordering_is_total() {
    assert!(Verdict::Passed.is_success());
    for v in [
        Verdict::Failed,
        Verdict::Unsupported,
        Verdict::NotExecuted,
        Verdict::Inconclusive,
    ] {
        assert!(!v.is_success(), "{v:?} must not read as success");
    }
    // Ord is derived in declaration order; Passed is the smallest.
    assert!(Verdict::Passed < Verdict::Failed);
    assert!(Verdict::Inconclusive > Verdict::NotExecuted);
}

#[test]
fn whitespace_and_case_differences_are_failures_not_passes() {
    assert_eq!(classify(Some("ok"), Some("ok ")), Verdict::Failed);
    assert_eq!(classify(Some("OK"), Some("ok")), Verdict::Failed);
    assert_eq!(classify(Some("ok"), Some("ok\n")), Verdict::Failed);
}
