//! Cross-backend parity verdict model (bootstrap).
//!
//! The repository README requires conformance results to distinguish
//! PASSED, FAILED, UNSUPPORTED, NOT_EXECUTED and INCONCLUSIVE. This crate
//! provides that verdict vocabulary plus the comparison rules used when
//! two backends are run against the same input.

/// Outcome of a single parity check between two backends.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Verdict {
  /// Both backends produced identical output.
  Passed,
  /// Both backends produced output, but it differs.
  Failed,
  /// The backend cannot run this input at all.
  Unsupported,
  /// Neither backend ran (e.g. the case was filtered out).
  NotExecuted,
  /// Exactly one side produced output, so parity is undecided.
  Inconclusive,
}

impl Verdict {
  /// The README-canonical label for this verdict.
  pub fn as_str(&self) -> &'static str {
    match self {
      Verdict::Passed => "PASSED",
      Verdict::Failed => "FAILED",
      Verdict::Unsupported => "UNSUPPORTED",
      Verdict::NotExecuted => "NOT_EXECUTED",
      Verdict::Inconclusive => "INCONCLUSIVE",
    }
  }

  /// True only for `Passed`; the README warns that skipped or unsupported
  /// results must not read as success.
  pub fn is_success(&self) -> bool {
    matches!(self, Verdict::Passed)
  }
}

/// Classify a parity check from the outputs each backend produced.
///
/// `None` means the backend produced no output for this case.
pub fn classify(expected: Option<&str>, actual: Option<&str>) -> Verdict {
  match (expected, actual) {
    (None, None) => Verdict::NotExecuted,
    (Some(_), None) | (None, Some(_)) => Verdict::Inconclusive,
    (Some(e), Some(a)) if e == a => Verdict::Passed,
    (Some(_), Some(_)) => Verdict::Failed,
  }
}

/// Compare two backend outputs directly; convenience over `classify`.
pub fn compare(expected: Option<&str>, actual: Option<&str>) -> Verdict {
  classify(expected, actual)
}