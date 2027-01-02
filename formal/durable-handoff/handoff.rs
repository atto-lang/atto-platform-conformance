//! A real consensus group per case, with one OS process per voter.
//! Grow or shrink from five before killing a minority including the leader.
mod support;
use atto_eventlog::Error as JournalError;
use atto_eventlog_net::{Error, Stream};
use support::*;

#[test]
fn node_process() {
    support::node_process();
}

fn exercise(size: u64) {
    let mut cluster = Cluster::new(&["handoff"], 8);
    let mut members: Vec<_> = (1..=5).collect();
    cluster.becomes(&members);
    while members.len() < size as usize {
        let node = cluster.create(&members);
        cluster.admin().change(Some(&node), None).unwrap();
        members.push(node.id);
        cluster.becomes(&members);
    }
    while members.len() > size as usize {
        let old = members.pop().unwrap();
        cluster.admin().change(None, Some(old)).unwrap();
        cluster.becomes(&members);
        cluster.kill(old);
    }
    let mut old = cluster.stream("handoff", 1);
    let (first, head) = old.take().unwrap();
    assert_eq!(head, 0);
    for i in 0..16 {
        let reply = add(&mut old, first, i, &format!("before-{i}")).unwrap();
        assert_eq!(reply.receipt().head, i + 1);
    }
    let leader = cluster.leader(&members);
    let mut lost = vec![leader];
    lost.extend(
        members
            .iter()
            .copied()
            .filter(|&i| i != leader)
            .take((size / 2 - 1) as usize),
    );
    for &id in &lost {
        cluster.kill(id);
    }
    let survivors: Vec<_> = members
        .iter()
        .copied()
        .filter(|id| !lost.contains(id))
        .collect();
    assert_eq!(survivors.len() as u64, size / 2 + 1);
    let elected = cluster.leader(&survivors);
    let mut next = cluster.stream("handoff", 1);
    let (epoch, at) = next.take().unwrap();
    assert!(epoch > first);
    assert_eq!(at, 16);
    // Reconcile the last operation as if the client lost its reply.
    let replay = add(&mut next, epoch, 15, "before-15").unwrap();
    assert_eq!(replay.receipt().reply, b"before-15");
    assert_eq!(replay.receipt().head, 16);
    // Contact with the old leader was lost. A transport retry can hide
    // the refusal behind Unknown. Require the exact fence on a direct call.
    let late = add(&mut old, first, 16, "late");
    eprintln!("{size} voters, old connection result {late:?}");
    assert!(
        matches!(late, Err(Error::Unknown))
            || matches!(late, Err(Error::Refused(JournalError::StaleEpoch { current })) if current == epoch),
        "{late:?}"
    );
    let mut direct = Stream::new(cluster.client_of("handoff", elected), stream("handoff", 1));
    let refusal = add(&mut direct, first, 16, "late");
    assert!(
        matches!(refusal, Err(Error::Refused(JournalError::StaleEpoch { current })) if current == epoch),
        "{refusal:?}"
    );
    for i in 16..32 {
        let reply = add(&mut next, epoch, i, &format!("after-{i}")).unwrap();
        assert_eq!(reply.receipt().head, i + 1);
    }
    for &id in &lost {
        cluster.start(id);
    }
    cluster.becomes(&members);
    let expected: Vec<_> = (0..16)
        .map(|n| format!("before-{n}"))
        .chain((16..32).map(|n| format!("after-{n}")))
        .collect();
    for id in members {
        cluster.reaches(id, next.client.seen());
        let mut replica = Stream::new(cluster.client_of("handoff", id), stream("handoff", 1));
        assert_eq!(payloads(&mut replica), expected, "voter {id} of {size}");
    }
}
#[test]
fn three_voters() {
    exercise(3);
}
#[test]
fn five_voters() {
    exercise(5);
}
#[test]
fn seven_voters() {
    exercise(7);
}
