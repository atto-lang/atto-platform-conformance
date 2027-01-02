//! Verify the observations of one reviewed Spin launcher. This does not attest a compiler build.
use serde::Deserialize;
use std::{collections::BTreeSet, io, process::ExitCode};

const LINKED: [&str; 4] = [
    "tests/fixtures/alloc-budget-growth-v2.atto",
    "tests/fixtures/alloc-budget-growth-monotonic-v6.atto",
    "tests/fixtures/escape-reserve-composition-v7.atto",
    "tests/fixtures/html-text-width-v1.atto",
];

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Replay {
    backend: String,
    #[serde(default)]
    nominal_probe: bool,
    spin: String,
    compiler: String,
    adapter: String,
    sources: Vec<String>,
    router: String,
    router_baseline: String,
    router_guests: Vec<String>,
    probe: String,
    execution: String,
}

// Deserialize exact schemas so duplicate fields, partial objects and mixed profiles fail.
#[derive(Deserialize)]
#[serde(deny_unknown_fields, untagged)]
enum Http {
    Server {
        result: String,
        checks: u32,
        functional_checks: u32,
        raw_wire_checks: u32,
    },
    Concurrent {
        result: String,
        fixture: String,
        shared: u32,
        isolated: u32,
        accepted: u32,
        completed: u32,
        active: u32,
        peak_active: u32,
        routing_samples: u32,
    },
}

fn exactly(lines: &[&str], prefix: &str, expected: &str) -> Result<(), String> {
    let mut hits = lines.iter().filter(|line| line.starts_with(prefix));
    if hits.next().copied() != Some(expected) || hits.next().is_some() {
        return Err(format!("missing, incorrect or repeated {prefix}"));
    }
    Ok(())
}

fn inventory(lines: &[&str], prefix: &str, paths: &BTreeSet<&str>) -> Result<(), String> {
    let mut expected = paths.clone();
    for path in lines.iter().filter_map(|line| line.strip_prefix(prefix)) {
        if !expected.remove(path) {
            return Err(format!("unexpected or repeated {prefix}{path}"));
        }
    }
    if let Some(path) = expected.first() {
        return Err(format!("missing {prefix}{path}"));
    }
    Ok(())
}

fn verify(r: &Replay) -> Result<serde_json::Value, String> {
    let mut modules = BTreeSet::new();
    let mut programs = BTreeSet::new();
    let mut linked = BTreeSet::new();
    for path in r.sources.iter().map(String::as_str) {
        let group = if path.starts_with("src/") || path == "examples/render_support/page.atto" {
            &mut modules
        } else if LINKED.contains(&path) {
            &mut linked
        } else if path.starts_with("examples/")
            || path.starts_with("tests/")
            || matches!(
                path,
                "verification/html_text.atto"
                    | "verification/http_text_actor.atto"
                    | "verification/http_unary_actor.atto"
            )
        {
            &mut programs
        } else {
            return Err(format!("unclassified Spin source {path}"));
        };
        if !group.insert(path) {
            return Err(format!("duplicate source {path}"));
        }
    }
    if modules.is_empty() || programs.is_empty() || linked.len() != LINKED.len() {
        return Err("incomplete Spin checkout".into());
    }
    let probes: BTreeSet<_> = programs.union(&linked).copied().collect();
    let label = match (r.backend.as_str(), r.nominal_probe) {
        ("llvm", true) => "llvm-nominal",
        ("net", true) => "net-nominal",
        ("cranelift", true) => "cranelift-nominal",
        ("llvm", false) => "llvm-cpp",
        ("java" | "graal" | "net" | "cranelift", false) => &r.backend,
        _ => return Err("unknown backend or probe mode".into()),
    };
    let probe: Vec<_> = r.probe.lines().map(str::trim).collect();
    exactly(&probe, "CONTROL ", &format!("CONTROL {label}"))?;
    let names = probes
        .iter()
        .map(|path| format!("{label} {path}"))
        .collect::<Vec<_>>();
    inventory(
        &probe,
        "PROBE ",
        &names.iter().map(String::as_str).collect(),
    )?;
    exactly(
        &probe,
        "COMPILE_ONLY ",
        &format!(
            "COMPILE_ONLY backend={label} passed={} failed=0 guest_execution=NOT_EXECUTED",
            probes.len()
        ),
    )?;

    let lines: Vec<_> = r.execution.lines().map(str::trim).collect();
    for (key, value) in [
        ("BACKEND=", &r.backend),
        ("SPIN_HEAD=", &r.spin),
        ("COMPILER_HEAD=", &r.compiler),
        ("ADAPTER_GIT_BLOB=", &r.adapter),
        ("ROUTER_HEAD=", &r.router),
        ("ROUTER_HISTORICAL_COMPILER=", &r.router_baseline),
        ("ROUTER_CANDIDATE_COMPILER=", &r.compiler),
    ] {
        exactly(&lines, key, &format!("{key}{value}"))?;
    }
    let router: BTreeSet<_> = r.router_guests.iter().map(String::as_str).collect();
    if router.len() != r.router_guests.len() || !router.contains("tests/router_semantics.atto") {
        return Err("incomplete or repeated router inventory".into());
    }
    inventory(&lines, "ROUTER_CANDIDATE_GOLDEN_PASS=", &router)?;
    exactly(
        &lines,
        "ROUTER_CANDIDATE_GOLDENS_PASS=",
        &format!("ROUTER_CANDIDATE_GOLDENS_PASS={}", router.len()),
    )?;
    inventory(&lines, "CHECK: ", &programs)?;
    inventory(&lines, "MODULE (checked through imports): ", &modules)?;
    inventory(&lines, "LINKED CANDIDATE: ", &linked)?;
    inventory(&lines, "LINKED_GUEST_PASS: ", &linked)?;
    if lines.iter().any(|s| s.starts_with("LINKED_GUEST_BLOCKED")) {
        return Err("blocked linked guest".into());
    }
    let mut server = 0;
    let mut concurrent = 0;
    for line in lines.iter().filter(|l| l.starts_with('{')) {
        match serde_json::from_str::<Http>(line)
            .map_err(|e| format!("malformed HTTP receipt: {e}"))?
        {
            Http::Server {
                result,
                checks: 151,
                functional_checks: 126,
                raw_wire_checks: 25,
            } if result == "PASS" => server += 1,
            Http::Concurrent {
                result,
                fixture,
                shared: 16,
                isolated: 16,
                accepted: 33,
                completed: 33,
                active: 0,
                peak_active: 2..=33,
                routing_samples: 32,
            } if result == "PASS" && fixture == "profiled-concurrent-server.atto" => {
                concurrent += 1
            }
            _ => return Err("failed or contradictory HTTP receipt".into()),
        }
    }
    if (server, concurrent) != (1, 1) {
        return Err("expected exactly one server and one concurrency receipt".into());
    }
    for expected in [
        "BOUNDED_HTML_TEXT_GUEST_PASS",
        "ALLOC_BUDGET_SCALAR_GUEST_PASS",
        "HTML_TEXT_GUEST_PASS=42",
        "SPIN_PACKAGE_CONSUMER_PASS",
        "SPIN_RESPONSE_OWNERSHIP_PASS transferred=1 borrowed_rejected=1 reuse_rejected=1 callsite_mut_rejected=1",
        "SPIN_DUAL_RENDER_GUEST_PASS shared=16 isolated=16 exact_pages=32",
        "SPIN_MIXED_GUEST_PASS shared=8 isolated=8",
        "serial responses=8 receive_peak=1",
        "pooled workers=4 responses=16",
        "SPIN_ACTOR_PROFILES_GUEST_PASS unary=8 serial=8 concurrent=8 pooled=16",
    ] {
        let prefix = expected.split([' ', '=']).next().unwrap();
        exactly(&lines, prefix, expected)?;
    }
    let mut peaks = lines.iter().filter(|s| s.starts_with("concurrent "));
    let peak = peaks
        .next()
        .and_then(|s| s.strip_prefix("concurrent responses=8 receive_peak="));
    if !matches!(peak, Some("2" | "3" | "4" | "5" | "6" | "7" | "8")) || peaks.next().is_some() {
        return Err("expected one concurrent receive peak from 2 to 8".into());
    }
    exactly(&lines, "SPIN_LOCAL_CANDIDATE_TESTS_PASS",
        &format!("SPIN_LOCAL_CANDIDATE_TESTS_PASS programs={} modules={} linked_executed={} linked_blocked_not_executed=0", programs.len(), modules.len(), linked.len()))?;
    Ok(
        serde_json::json!({"programs":programs.len(),"modules":modules.len(),"linked":linked.len(),"router":router.len()}),
    )
}

fn main() -> ExitCode {
    match serde_json::from_reader(io::stdin().lock())
        .map_err(|e| e.to_string())
        .and_then(|r| verify(&r))
    {
        Ok(counts) => {
            println!("{counts}");
            ExitCode::SUCCESS
        }
        Err(e) => {
            eprintln!("Spin evidence rejected: {e}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Replay {
        let mut sources = vec!["tests/server.atto", "examples/mixed.atto"];
        sources.extend(LINKED);
        let mut probe = "CONTROL java\n".to_owned();
        for path in &sources {
            probe.push_str(&format!("PROBE java {path}\n"));
        }
        probe
            .push_str("COMPILE_ONLY backend=java passed=6 failed=0 guest_execution=NOT_EXECUTED\n");
        sources.extend(["src/http.atto", "examples/render_support/page.atto"]);
        Replay {
            backend: "java".into(),
            nominal_probe: false,
            spin: "spin-commit".into(),
            compiler: "compiler-commit".into(),
            adapter: "adapter-blob".into(),
            router: "router-commit".into(),
            router_baseline: "historical-compiler".into(),
            router_guests: vec![
                "tests/router_semantics.atto".into(),
                "tests/guest_a.atto".into(),
            ],
            sources: sources.into_iter().map(str::to_owned).collect(),
            probe,
            execution: include_str!("valid.txt").to_owned(),
        }
    }

    #[test]
    fn native_probe_labels_are_bound_to_the_requested_frontend() {
        for backend in ["llvm", "cranelift", "net"] {
            let mut row = sample();
            row.backend = backend.into();
            row.execution = row
                .execution
                .replace("BACKEND=java", &format!("BACKEND={backend}"));
            let legacy = if backend == "llvm" {
                "llvm-cpp"
            } else {
                backend
            };
            let old_probe = row.probe.replace("java", legacy);
            let nominal = row.probe.replace("java", &format!("{backend}-nominal"));
            row.probe = old_probe.clone();
            assert!(verify(&row).is_ok());
            row.nominal_probe = true;
            assert!(verify(&row).is_err());
            row.probe = nominal;
            assert!(verify(&row).is_ok());
            row.nominal_probe = false;
            assert!(verify(&row).is_err());
        }
        let mut row = sample();
        row.nominal_probe = true;
        assert!(verify(&row).is_err());
    }

    #[test]
    fn every_row_is_required_exactly_once() {
        let r = sample();
        assert_eq!(
            verify(&r).unwrap(),
            serde_json::json!({"programs":2,"modules":2,"linked":4,"router":2})
        );
        for line in r.execution.lines() {
            let mut candidate = sample();
            candidate.execution = r.execution.replacen(line, "", 1);
            assert!(verify(&candidate).is_err(), "missing {line}");
            candidate.execution = format!("{}{line}\n", r.execution);
            assert!(verify(&candidate).is_err(), "duplicate {line}");
        }
    }

    #[test]
    fn partial_or_contradictory_replay_fails() {
        for (from, to) in [
            ("checks\": 151", "checks\": 144"),
            ("functional_checks\": 126", "functional_checks\": 119"),
            ("raw_wire_checks\": 25", "raw_wire_checks\": 24"),
            ("active\": 0", "active\": 1"),
            ("peak_active\": 12", "peak_active\": 1"),
            ("exact_pages=32", "exact_pages=31"),
            (
                "linked_blocked_not_executed=0",
                "linked_blocked_not_executed=1",
            ),
            (
                "serial responses=8 receive_peak=1",
                "serial responses=8 receive_peak=2",
            ),
            (
                "concurrent responses=8 receive_peak=4",
                "concurrent responses=8 receive_peak=1",
            ),
            (
                "pooled workers=4 responses=16",
                "pooled workers=5 responses=16",
            ),
            ("programs=2", "programs=1"),
            ("modules=2", "modules=3"),
            ("linked_executed=4", "linked_executed=3"),
            ("adapter-blob", "different-blob"),
            ("ROUTER_HEAD=router-commit", "ROUTER_HEAD=other"),
            (
                "ROUTER_HISTORICAL_COMPILER=historical-compiler",
                "ROUTER_HISTORICAL_COMPILER=other",
            ),
            (
                "ROUTER_CANDIDATE_COMPILER=compiler-commit",
                "ROUTER_CANDIDATE_COMPILER=other",
            ),
            ("GOLDENS_PASS=2", "GOLDENS_PASS=3"),
            ("tests/guest_a.atto", "tests/router_semantics.atto"),
            ("tests/guest_a.atto", "tests/guest_b.atto"),
            ("compiler-commit", "a-new-compiler"),
            ("spin-commit", "another-spin"),
            ("reuse_rejected=1", "reuse_rejected=0"),
            ("tests/server.atto", "examples/mixed.atto"),
            ("\"active\": 0", "\"active\": 1, \"active\": 0"),
        ] {
            let mut r = sample();
            assert!(r.execution.contains(from), "{from}");
            r.execution = r.execution.replace(from, to);
            assert!(verify(&r).is_err(), "{to}");
        }
        for extra in [
            "serial responses=8 receive_peak=2",
            "concurrent responses=8 receive_peak=1",
            "LINKED_GUEST_BLOCKED_NOT_EXECUTED: tests/server.atto",
            "COMPILER_HEAD=stale",
            r#"{"result":"FAIL","checks":150}"#,
        ] {
            let mut r = sample();
            r.execution.push_str(extra);
            assert!(verify(&r).is_err(), "{extra}");
        }
    }

    #[test]
    fn same_count_cannot_hide_an_omitted_source() {
        let mut r = sample();
        r.probe = r.probe.replace("tests/server.atto", "examples/mixed.atto");
        assert!(verify(&r).is_err());
        let mut r = sample();
        r.sources[0] = "tests/replacement.atto".into();
        assert!(verify(&r).is_err());
    }

    #[test]
    fn each_backend_binds_its_probe_and_execution() {
        for (backend, label) in [
            ("java", "java"),
            ("graal", "graal"),
            ("llvm", "llvm-cpp"),
            ("net", "net"),
            ("cranelift", "cranelift"),
        ] {
            let mut r = sample();
            r.backend = backend.into();
            r.probe = r.probe.replace("java", label);
            r.execution = r
                .execution
                .replace("BACKEND=java", &format!("BACKEND={backend}"));
            assert!(verify(&r).is_ok(), "{backend}");
            r.probe.push_str("PROBE java tests/server.atto\n");
            assert!(verify(&r).is_err());
        }
    }
}
