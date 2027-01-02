//! Run as an integration test in the pinned atto-eventlog checkout.
//! The oracle uses call identity and a counter, independent of SQL and event digests.
use atto_eventlog::{
    actor::{Actor, Admission, Call, Grant},
    Appended, Error, Event, Key, StreamId,
};
use std::path::Path;

fn stream() -> StreamId {
    StreamId::new("team", "example", "Counter", Key::Int(1)).unwrap()
}

fn restore(path: &Path, route: Grant, expected: i64) -> Actor {
    let mut actor = Actor::take_over(path, stream(), route).unwrap();
    let mut count = 0;
    assert!(matches!(actor.status(), Err(Error::Reserved)));
    let ready = actor
        .recover(|record| {
            count += 1;
            assert_eq!(record.sequence, count);
            assert_eq!(record.event.payload, count.to_be_bytes());
            Ok(())
        })
        .unwrap();
    assert_eq!(count, expected);
    assert_eq!(ready, route);
    actor
}

fn change(count: i64) -> Event {
    Event {
        kind: 1,
        schema: 1,
        payload: count.to_be_bytes().to_vec(),
    }
}

#[test]
fn handoff_at_each_durable_boundary() {
    // Every six calls include each cut once, with different alignments
    // against sender rotation and the 64-event recovery page boundary.
    for senders in [3, 5, 7] {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("history.db");
        let mut route = Grant {
            directory: 100,
            incarnation: 9,
        };
        let mut actor = Actor::provision(&path, stream(), route, senders).unwrap();
        actor
            .recover(|_| panic!("unexpected previous lifetime"))
            .unwrap();
        let mut deliveries = std::collections::BTreeSet::new();
        let mut attempts = 0;
        for head in 0..132_i64 {
            let sender = head % i64::from(senders) + 1;
            let call = Call {
                sender,
                session: 1,
                number: head / i64::from(senders) + 1,
            };
            let request = head.to_be_bytes();
            let value = (head + 1).to_be_bytes();
            let cut = head % 6;
            for phase in 0..6 {
                if phase == cut {
                    let previous = route;
                    route.directory += 7; // same incarnation, different authority
                    let next = restore(&path, route, head + i64::from(phase >= 2));
                    assert!(matches!(
                        actor.admit(previous, call, &request),
                        Err(Error::StaleEpoch { .. })
                    ));
                    assert!(matches!(
                        actor.complete(call, head, &request, &[], &[], &[]),
                        Err(Error::StaleEpoch { .. })
                    ));
                    actor = next;
                    assert!(matches!(
                        actor.admit(previous, call, &request),
                        Err(Error::StaleEpoch { .. })
                    ));
                }
                match phase {
                    0 => assert_eq!(
                        actor.admit(route, call, &request).unwrap(),
                        Admission::Queued
                    ),
                    1 => {
                        assert_eq!(
                            actor.admit(route, call, &request).unwrap(),
                            Admission::Pending
                        );
                        assert_eq!(actor.next_after(0).unwrap(), Some((call, request.to_vec())));
                        let result = actor
                            .complete(
                                call,
                                head,
                                &request,
                                &[change(head + 1)],
                                &value,
                                &[value.to_vec()],
                            )
                            .unwrap();
                        assert!(matches!(result, Appended::Committed(_)));
                    }
                    2 => {
                        assert!(
                            matches!(actor.admit(route,call,&request),Ok(Admission::Replayed(r)) if r.reply == value && r.head==head+1)
                        );
                        assert!(matches!(
                            actor.admit(route, call, b"different"),
                            Err(Error::OperationConflict)
                        ));
                        assert!(!actor.retire(call).unwrap());
                        let effects = actor.pending(2).unwrap();
                        assert_eq!(effects.len(), 1);
                        let e = effects[0].effect();
                        assert_eq!(e.payload, value);
                        // The sink commits, then the first confirmation is lost.
                        assert!(deliveries.insert((e.operation.clone(), e.position)));
                        attempts += 1;
                    }
                    3 => {
                        let effects = actor.pending(2).unwrap();
                        assert_eq!(effects.len(), 1);
                        let e = effects[0].effect();
                        assert!(!deliveries.insert((e.operation.clone(), e.position)));
                        attempts += 1;
                        assert!(actor.delivered(&effects[0]).unwrap());
                    }
                    4 => assert!(actor.retire(call).unwrap()),
                    _ => {
                        assert_eq!(
                            actor.admit(route, call, &request).unwrap(),
                            Admission::Retired
                        );
                        let status = actor.status().unwrap();
                        assert_eq!(status.event_head, head + 1);
                        assert_eq!(
                            (status.queued, status.receipts, status.undelivered),
                            (0, 0, 0)
                        );
                        assert!(status.senders <= senders);
                    }
                }
            }
        }
        assert_eq!(deliveries.len(), 132);
        assert_eq!(attempts, 264);
        route.directory += 1;
        let mut final_owner = restore(&path, route, 132);
        assert_eq!(final_owner.status().unwrap().senders, senders);
    }
}
