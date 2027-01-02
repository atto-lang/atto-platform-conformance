//! Tests for the parity verdict model and comparison rules.

use atto_parity_core::{Verdict, classify, compare};

#[test]
fn identical_output_passes() {
  assert_eq!(classify(Some("ok"), Some("ok")), Verdict::Passed);
}

#[test]
fn differing_output_fails() {
  assert_eq!(classify(Some("ok"), Some("nope")), Verdict::Failed);
}

#[test]
fn empty_outputs_compare_identically() {
  assert_eq!(classify(Some(""), Some("")), Verdict::Passed);
}

#[test]
fn missing_both_sides_is_not_executed() {
  assert_eq!(classify(None, None), Verdict::NotExecuted);
}

#[test]
fn one_missing_side_is_inconclusive() {
  assert_eq!(classify(Some("ok"), None), Verdict::Inconclusive);
  assert_eq!(classify(None, Some("ok")), Verdict::Inconclusive);
}

#[test]
fn compare_mirrors_classify() {
  assert_eq!(compare(Some("a"), Some("a")), classify(Some("a"), Some("a")));
  assert_eq!(compare(Some("a"), None), classify(Some("a"), None));
}

#[test]
fn only_passed_counts_as_success() {
  let all = [
    Verdict::Passed,
    Verdict::Failed,
    Verdict::Unsupported,
    Verdict::NotExecuted,
    Verdict::Inconclusive,
  ];
  for verdict in all {
    assert_eq!(verdict.is_success(), verdict == Verdict::Passed);
  }
}

#[test]
fn verdict_labels_match_readme_vocabulary() {
  assert_eq!(Verdict::Passed.as_str(), "PASSED");
  assert_eq!(Verdict::Failed.as_str(), "FAILED");
  assert_eq!(Verdict::Unsupported.as_str(), "UNSUPPORTED");
  assert_eq!(Verdict::NotExecuted.as_str(), "NOT_EXECUTED");
  assert_eq!(Verdict::Inconclusive.as_str(), "INCONCLUSIVE");
}

#[test]
fn verdicts_have_stable_ordering() {
  assert!(Verdict::Passed < Verdict::Failed);
  assert!(Verdict::NotExecuted < Verdict::Inconclusive);
}

#[test]
fn unsupported_is_explicit_and_never_silent() {
  // The README requires rejecting unsupported operations instead of
  // silently succeeding; the verdict exists so callers must handle it.
  assert!(!Verdict::Unsupported.is_success());
}