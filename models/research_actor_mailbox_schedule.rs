//! Host-only schedule oracle: two senders, two ordered messages each,
//! one FIFO mailbox, one receiver, capacity 1 or 2. No weak memory,
//! cancellation, actor restart, distributed transport or guest proof.
use std::collections::{BTreeSet, VecDeque};

#[derive(Clone, Debug, Default)]
struct State {
    sent: [u8; 2],
    queue: VecDeque<(u8, u8)>,
    accepted: Vec<(u8, u8)>,
    received: Vec<(u8, u8)>,
}

fn step(s: &State, action: u8, cap: usize, lifo_mutant: bool) -> Option<State> {
    let mut n = s.clone();
    match action {
        0 | 1 => {
            let i = usize::from(action);
            if n.sent[i] == 2 || n.queue.len() >= cap {
                return None;
            }
            let message = (action, n.sent[i]);
            n.sent[i] += 1;
            n.queue.push_back(message);
            n.accepted.push(message);
        }
        2 => {
            let message = if lifo_mutant {
                n.queue.pop_back()?
            } else {
                n.queue.pop_front()?
            };
            n.received.push(message);
        }
        _ => return None,
    }
    Some(n)
}

fn visit(
    state: State,
    path: &mut Vec<u8>,
    cap: usize,
    mutant: bool,
    traces: &mut BTreeSet<Vec<u8>>,
) -> bool {
    assert!(state.queue.len() <= cap);
    assert_eq!(state.accepted.len(), state.received.len() + state.queue.len());
    assert_eq!(state.accepted.iter().copied().collect::<BTreeSet<_>>().len(), state.accepted.len());
    if path.len() == 8 {
        assert_eq!(state.sent, [2, 2]);
        assert!(state.queue.is_empty());
        traces.insert(path.clone());
        return state.accepted == state.received;
    }
    let mut invariant = true;
    for action in 0..3 {
        if let Some(next) = step(&state, action, cap, mutant) {
            path.push(action);
            invariant &= visit(next, path, cap, mutant, traces);
            path.pop();
        }
    }
    invariant
}

/// Independent declarative oracle: prefix counts, no mailbox implementation.
fn legal(schedule: &[u8], cap: usize) -> bool {
    let mut count = [0usize; 3];
    for &action in schedule {
        count[usize::from(action)] += 1;
        let sent = count[0] + count[1];
        if count[0] > 2 || count[1] > 2 || count[2] > sent || sent - count[2] > cap {
            return false;
        }
    }
    count == [2, 2, 4]
}

#[test]
fn all_bounded_mailbox_schedules_equal_declarative_oracle() {
    for cap in [1, 2] {
        let mut expected = BTreeSet::new();
        for code in 0u32..3u32.pow(8) {
            let mut n = code;
            let mut path = Vec::new();
            for _ in 0..8 {
                path.push((n % 3) as u8);
                n /= 3;
            }
            if legal(&path, cap) {
                expected.insert(path);
            }
        }
        let mut actual = BTreeSet::new();
        assert!(visit(State::default(), &mut Vec::new(), cap, false, &mut actual));
        assert!(!actual.is_empty());
        assert_eq!(actual, expected);
        println!("capacity={cap} complete_schedules={}", actual.len());
    }
}

#[test]
fn lifo_mutant_is_detected_at_capacity_two() {
    let mut actual = BTreeSet::new();
    assert!(!visit(State::default(), &mut Vec::new(), 2, true, &mut actual));
    assert!(!actual.is_empty());
}
