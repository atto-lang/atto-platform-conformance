//! Bounded reference model only: no cryptography, compiler or guest execution.
//! Run: rustc --edition=2021 -D warnings --test models/security_lifecycle_v2.rs -o /tmp/security-model && /tmp/security-model --nocapture
use std::collections::{HashSet, VecDeque};

#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
enum Open { Idle, Pending, Verified, Published, Discarded }
#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
enum Nonce { Empty, Reserved(u8), Burned(u8) }
#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
struct State {
    generation: u8,
    active: bool,
    next: u8,
    nonce: [Nonce; 2],
    open: [Open; 2],
}
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Fault { None, PublishEarly, ReuseNonce, PublishRevoked, ReopenOldGeneration }
#[derive(Clone, Copy, Debug)]
enum Action { Reserve, Seal, Start, Auth, Fail, Cancel, Publish, Retire, Restore }
const INITIAL: State = State { generation: 0, active: true, next: 0,
    nonce: [Nonce::Empty; 2], open: [Open::Idle; 2] };

fn successors(s: State, fault: Fault) -> Vec<(Action, State)> {
    let mut out = Vec::new();
    for i in 0..2 {
        let mut n = s;
        if s.active && s.next < 2 && s.nonce[i] == Nonce::Empty {
            n.nonce[i] = Nonce::Reserved(s.next);
            n.next += 1;
            out.push((Action::Reserve, n));
        }
        n = s;
        if s.active {
            match s.nonce[i] {
                Nonce::Reserved(id) => {
                    n.nonce[i] = Nonce::Burned(id);
                    // One abstract attempt includes success, failure or cancellation.
                    out.push((Action::Seal, n));
                }
                Nonce::Burned(id) if fault == Fault::ReuseNonce => {
                    n.nonce[i] = Nonce::Reserved(id);
                    out.push((Action::Reserve, n));
                }
                _ => {}
            }
        }
        n = s;
        match s.open[i] {
            Open::Idle if s.active => {
                n.open[i] = Open::Pending;
                out.push((Action::Start, n));
            }
            Open::Pending => {
                if s.active {
                    n.open[i] = Open::Verified;
                    out.push((Action::Auth, n));
                    if fault == Fault::PublishEarly {
                        n.open[i] = Open::Published;
                        out.push((Action::Publish, n));
                    }
                }
                n = s;
                n.open[i] = Open::Discarded;
                out.push((Action::Fail, n));
            }
            Open::Verified if s.active => {
                n.open[i] = Open::Published;
                out.push((Action::Publish, n));
            }
            Open::Discarded if !s.active && fault == Fault::PublishRevoked => {
                n.open[i] = Open::Published;
                out.push((Action::Publish, n));
            }
            _ => {}
        }
        if matches!(s.open[i], Open::Pending | Open::Verified) {
            n = s;
            n.open[i] = Open::Discarded;
            out.push((Action::Cancel, n));
        }
    }
    if s.active {
        let mut n = s;
        n.active = false;
        for i in 0..2 {
            if let Nonce::Reserved(id) = n.nonce[i] { n.nonce[i] = Nonce::Burned(id); }
            if matches!(n.open[i], Open::Pending | Open::Verified) { n.open[i] = Open::Discarded; }
        }
        out.push((Action::Retire, n));
    } else if s.generation == 0 {
        // Restore admits a fresh key incarnation, never a stale key or pending operation.
        let n = if fault == Fault::ReopenOldGeneration {
            State { active: true, ..s }
        } else {
            State { generation: 1, ..INITIAL }
        };
        out.push((Action::Restore, n));
    }
    out
}

fn invariant(s: State, action: Action, n: State) -> bool {
    if n.next > 2 || n.generation > 1 || n.generation < s.generation { return false; }
    if !n.active && (n.open.iter().any(|v| matches!(v, Open::Pending | Open::Verified))
        || n.nonce.iter().any(|v| matches!(v, Nonce::Reserved(_)))) { return false; }
    let ids = n.nonce.map(|v| match v { Nonce::Empty => None,
        Nonce::Reserved(id) | Nonce::Burned(id) => Some(id) });
    if ids[0].is_some() && ids[0] == ids[1] { return false; }
    if ids.iter().flatten().any(|&id| id >= n.next) { return false; }
    if matches!(action, Action::Restore) {
        return !s.active && n.active && n.generation == s.generation + 1
            && n.next == 0 && n.nonce == INITIAL.nonce && n.open == INITIAL.open;
    }
    if n.generation != s.generation || n.next < s.next || (!s.active && n.active) { return false; }
    for i in 0..2 {
        if matches!(s.nonce[i], Nonce::Burned(_)) && n.nonce[i] != s.nonce[i] { return false; }
        if n.open[i] == Open::Published && s.open[i] != Open::Published
            && !(s.active && n.active && s.open[i] == Open::Verified) { return false; }
        if s.open[i] == Open::Published && n.open[i] != Open::Published { return false; }
    }
    true
}
type Counterexample = (State, Action, State);
fn explore(fault: Fault) -> Result<(usize, usize), Counterexample> {
    let mut seen = HashSet::from([INITIAL]);
    let mut queue = VecDeque::from([INITIAL]);
    let mut edges = 0;
    while let Some(s) = queue.pop_front() {
        for (action, n) in successors(s, fault) {
            edges += 1;
            if !invariant(s, action, n) { return Err((s, action, n)); }
            if seen.insert(n) { queue.push_back(n); }
        }
    }
    Ok((seen.len(), edges))
}

#[test]
fn complete_bounded_interleavings() {
    let (states, edges) = explore(Fault::None).expect("invariant failure");
    // Independently enumerated reference counts; a lost transition must fail CI.
    assert_eq!((states, edges), (740, 3055));
    println!("HOST_MODEL_ONLY states={states} edges={edges}");
}

#[test]
fn negative_controls() {
    for fault in [Fault::PublishEarly, Fault::ReuseNonce, Fault::PublishRevoked, Fault::ReopenOldGeneration] {
        let witness = explore(fault).expect_err("mutation survived");
        println!("{fault:?}: {witness:?}");
    }
}
