//! Reference model for the bounded three-child recovery fixture profile.
//! The actor runtime is exercised separately by each backend.
use std::{collections::BTreeSet, fs, path::Path};

const ROOT: &str = "fixtures/supervision/recovery-v1";

fn verify(row: &str) {
    let parts: Vec<_> = row.split('\t').collect();
    assert_eq!(parts.len(), 7);
    let source = fs::read_to_string(Path::new(ROOT).join(format!("{}.atto", parts[0]))).unwrap();
    let field = |key: &str| {
        source
            .lines()
            .find_map(|s| s.trim().strip_prefix(key))
            .unwrap()
            .trim_end_matches(',')
    };
    let limit: usize = field("max_restarts: ").parse().unwrap();
    let width: u64 = field("within_ms: ").parse().unwrap();
    assert!(width > 0);
    let span = match field("strategy: ") {
        "#one_for_one" => 1..2,
        "#one_for_all" => 0..3,
        "#rest_for_one" => 1..3,
        _ => panic!("unknown strategy"),
    };
    let children: Vec<_> = source
        .lines()
        .filter_map(|s| s.trim().strip_prefix("await self.spawn_actor("))
        .map(|s| {
            s.strip_suffix(");")
                .unwrap()
                .split_once("(), restart: #")
                .unwrap()
        })
        .collect();
    assert_eq!(
        children.iter().map(|c| c.0).collect::<Vec<_>>(),
        ["Store", "Worker", "Sink"]
    );
    let mut starts = [1usize; 3];
    let mut charges = Vec::<u64>::new();
    let mut events = 0;
    let mut outcome = "running";
    for time in parts[1].split(',').map(|s| s.parse::<u64>().unwrap()) {
        assert_eq!(outcome, "running", "fault after termination");
        if children[1].1 == "temporary" {
            outcome = "worker_stopped";
            continue;
        }
        charges.retain(|&t| time.checked_sub(t).expect("monotonic clock") < width);
        if charges.len() >= limit {
            outcome = "escalated";
            continue;
        }
        charges.push(time);
        events += 1;
        for index in span.clone() {
            match children[index].1 {
                "temporary" => (),
                "permanent" | "transient" => starts[index] += 1,
                _ => panic!("unknown mode"),
            }
        }
    }
    assert_eq!(
        starts,
        [parts[2], parts[3], parts[4]].map(|s| s.parse::<usize>().unwrap()),
        "{row}"
    );
    assert_eq!(events.to_string(), parts[5], "{row}");
    assert_eq!(outcome, parts[6], "{row}");
}

#[test]
fn replay_all_cases() {
    let data = fs::read_to_string(Path::new(ROOT).join("traces.tsv")).unwrap();
    let mut seen = BTreeSet::new();
    for row in data.lines().skip(1) {
        assert!(seen.insert(row), "duplicate trace");
        verify(row);
    }
    assert_eq!(seen.len(), 9);
}

#[test]
#[should_panic(expected = "group")]
fn a_group_is_one_budget_charge() {
    verify("group\t0\t2\t2\t2\t3\trunning");
}

#[test]
#[should_panic(expected = "single")]
fn exact_boundary_is_open() {
    verify("single\t0,10000\t1\t2\t1\t1\tescalated");
}
