//! Pilot plan validator. No compiler invocation, resource enforcement or evidence authentication.
//! rustc --edition=2021 --test tools/migration_phase_plan.rs -o /tmp/phase-plan-test
//! /tmp/phase-plan-test
//! rustc --edition=2021 tools/migration_phase_plan.rs -o /tmp/phase-plan
//! /tmp/phase-plan path/to/migration-pilot-phases.tsv
use std::{collections::BTreeSet, io::Read};

const LIMIT: usize = 64 * 1024;
const HEADER: &str = "mode\tphase\tboundary\tstatus";

fn validate(plan: &str) -> Result<usize, &'static str> {
    if plan.len() > LIMIT { return Err("oversized plan"); }
    let mut rows = plan.lines().filter(|line| !line.starts_with('#'));
    if rows.next() != Some(HEADER) { return Err("missing header"); }
    let mut seen = BTreeSet::new();
    for row in rows {
        let mut parts = row.split('\t');
        let (Some(mode), Some(phase), Some(boundary), Some(status), None) =
            (parts.next(), parts.next(), parts.next(), parts.next(), parts.next())
        else { return Err("invalid columns"); };
        let token = |s: &str| !s.is_empty() && s.len() <= 64 &&
            s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_');
        if !token(mode) || !token(phase) { return Err("invalid mode or phase"); }
        if !matches!(boundary, "compiler_process" | "compiler_frontend" | "compiler_artifact" |
            "persistent_session" | "linker_process" | "compiler_host" | "guest_process" | "guest_host") {
            return Err("unknown boundary");
        }
        if status != "not_executed" { return Err("plan cannot attest execution"); }
        if !seen.insert((mode, phase)) { return Err("duplicate phase"); }
        if seen.len() > 256 { return Err("too many phases"); }
    }
    if seen.is_empty() { return Err("empty plan"); }
    Ok(seen.len())
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args_os().skip(1);
    let path = args.next().ok_or("expected plan file")?;
    if args.next().is_some() { return Err("unexpected argument".into()); }
    let mut text = String::new();
    std::fs::File::open(path)?.take((LIMIT + 1) as u64).read_to_string(&mut text)?;
    let count = validate(&text)?;
    println!("valid proposed plan: {count} phases; execution NOT_VERIFIED");
    Ok(())
}

#[test]
fn rejects_nonplan_evidence_and_duplicates() {
    let row = "rust-native\tparse\tcompiler_frontend\tnot_executed";
    assert_eq!(validate(&format!("{HEADER}\n{row}\n")), Ok(1));
    assert!(validate(&format!("{HEADER}\n{row}\n{row}\n")).is_err());
    for status in ["passed", "skipped", "unsupported", ""] {
        assert!(validate(&format!("{HEADER}\nrust-native\tparse\tcompiler_frontend\t{status}\n")).is_err());
    }
}
#[test]
fn rejects_bad_boundaries_and_empty_plans() {
    assert!(validate(HEADER).is_err());
    assert!(validate(&format!("{HEADER}\nx\ty\tunknown\tnot_executed\n")).is_err());
    assert!(validate(&"x".repeat(LIMIT + 1)).is_err());
}
