// Host reference for the proposed local delivery contract. No guest execution.
use std::collections::BTreeMap;

const CAPACITY: usize = 2;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Status {
    Admitted,
    Denied,
    Terminated,
    Closed,
    Full,
}
use Status::*;

#[derive(Clone, Copy, Default, PartialEq, Eq)]
enum Life {
    /// Slot reserved, actor not spawned yet. Mail is held.
    Reserved,
    #[default]
    Running,
    Stopping,
    Ended,
}

#[derive(Default, Clone)]
struct Actor {
    life: Life,
    incarnation: u32,
    revoked: bool,
    /// Room held for sends of turns that have not committed.
    reserved: usize,
    /// Last number given to an accepted send.
    sequence: u32,
    queue: Vec<i32>,
    numbers: Vec<u32>,
}

impl Actor {
    /// A restart changes the incarnation and keeps the instance and its mail.
    fn restart(&mut self) {
        self.incarnation += 1;
    }
}

fn wire(ids: &[usize], actors: &[Actor]) -> Result<Vec<usize>, &'static str> {
    if ids.len() > 256 {
        return Err("ResourceLimit");
    }
    for (i, &id) in ids.iter().enumerate() {
        let actor = actors.get(id).ok_or("InvalidTarget")?;
        if actor.revoked || matches!(actor.life, Life::Stopping | Life::Ended) {
            return Err("InvalidTarget");
        }
        if ids[..i].contains(&id) {
            return Err("DuplicateTarget");
        }
    }
    Ok(ids.to_vec())
}

/// The uncommitted sends of one turn: target, value and sequence number.
#[derive(Default)]
struct Turn(Vec<(usize, i32, u32)>);

impl Turn {
    fn commit(self, actors: &mut [Actor]) {
        for (id, value, number) in self.0 {
            let actor = &mut actors[id];
            actor.reserved -= 1;
            if actor.life != Life::Ended {
                actor.queue.push(value);
                actor.numbers.push(number);
            }
        }
    }

    fn fail(self, actors: &mut [Actor]) {
        for (id, ..) in self.0 {
            actors[id].reserved -= 1;
        }
    }
}

/// Broadcast in a turn that commits straight away.
fn deliver(to: &[usize], actors: &mut [Actor], payload: impl FnOnce() -> i32) -> Vec<Status> {
    let mut turn = Turn::default();
    let report = broadcast(to, actors, &mut turn, payload);
    turn.commit(actors);
    report
}

fn broadcast(
    to: &[usize],
    actors: &mut [Actor],
    turn: &mut Turn,
    payload: impl FnOnce() -> i32,
) -> Vec<Status> {
    let value = payload();
    to.iter()
        .map(|&id| {
            let actor = &mut actors[id];
            if actor.revoked {
                Denied
            } else if actor.life == Life::Ended {
                Terminated
            } else if actor.life == Life::Stopping {
                Closed
            } else if actor.queue.len() + actor.reserved >= CAPACITY {
                Full
            } else {
                actor.reserved += 1;
                actor.sequence += 1;
                turn.0.push((id, value, actor.sequence));
                Admitted
            }
        })
        .collect()
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Topic {
    Lobby,
    Room { id: i32 },
}

struct PubSub {
    max_topics: usize,
    topics: BTreeMap<Topic, Vec<usize>>,
}

impl PubSub {
    fn new(max_topics: usize) -> Self {
        Self {
            max_topics,
            topics: BTreeMap::new(),
        }
    }

    fn subscribe(&mut self, id: usize, topic: Topic) -> Result<(), &'static str> {
        if !self.topics.contains_key(&topic) && self.topics.len() == self.max_topics {
            return Err("ResourceLimit");
        }
        let subscribers = self.topics.entry(topic).or_default();
        if !subscribers.contains(&id) {
            subscribers.push(id);
        }
        Ok(())
    }

    fn unsubscribe(&mut self, id: usize, topic: Topic) {
        if let Some(subscribers) = self.topics.get_mut(&topic) {
            subscribers.retain(|&other| other != id);
            if subscribers.is_empty() {
                self.topics.remove(&topic);
            }
        }
    }

    fn publish(&self, topic: Topic, value: i32, actors: &mut [Actor]) -> Vec<Status> {
        let to = self.topics.get(&topic).cloned().unwrap_or_default();
        deliver(&to, actors, || value)
    }
}

#[test]
fn a_broadcast_evaluates_once_and_preserves_fifo() {
    for n in [0, 1, 32, 40, 256] {
        let mut actors = vec![Actor::default(); n];
        let ids: Vec<_> = (0..n).rev().collect();
        let targets = wire(&ids, &actors).unwrap();
        let mut calls = 0;
        for x in [7, 8] {
            let report = deliver(&targets, &mut actors, || {
                calls += 1;
                x
            });
            assert_eq!(report, vec![Admitted; n]);
        }
        assert_eq!(calls, 2);
        assert!(actors.iter().all(|a| a.queue == [7, 8]));
    }
}

#[test]
fn every_status_is_reported_in_list_order() {
    let mut actors = vec![Actor::default(); 6];
    let targets = wire(&[5, 2, 3, 1, 4, 0], &actors).unwrap();
    actors[2].queue.extend([10, 11]);
    actors[3].life = Life::Ended;
    actors[1].life = Life::Stopping;
    // Missing authority is reported without revealing that the actor ended.
    actors[4].revoked = true;
    actors[4].life = Life::Ended;
    let report = deliver(&targets, &mut actors, || 9);
    assert_eq!(
        report,
        [Admitted, Full, Terminated, Closed, Denied, Admitted]
    );
    assert_eq!(actors[2].queue, [10, 11]);
    for i in [1, 3, 4] {
        assert!(actors[i].queue.is_empty());
    }
    for i in [5, 0] {
        assert_eq!(actors[i].queue, [9]);
    }
}

#[test]
fn a_restarted_target_keeps_its_mail_and_its_place() {
    let mut actors = vec![Actor::default(); 2];
    let targets = wire(&[0, 1], &actors).unwrap();
    assert_eq!(deliver(&targets, &mut actors, || 1), [Admitted, Admitted]);
    actors[0].restart();
    assert_eq!(deliver(&targets, &mut actors, || 2), [Admitted, Admitted]);
    assert_eq!(actors[0].incarnation, 1);
    assert_eq!(actors[0].queue, [1, 2]);
}

#[test]
fn invalid_lists_are_refused_whole() {
    let mut actors = vec![Actor::default(); 257];
    assert_eq!(wire(&[0, 1, 0], &actors), Err("DuplicateTarget"));
    assert_eq!(wire(&[0, 257], &actors), Err("InvalidTarget"));
    let all: Vec<_> = (0..257).collect();
    assert_eq!(wire(&all, &actors), Err("ResourceLimit"));
    actors[1].life = Life::Ended;
    assert_eq!(wire(&[0, 1], &actors), Err("InvalidTarget"));
}

#[test]
fn two_senders_share_one_bounded_mailbox() {
    let mut actors = vec![Actor::default(); 3];
    let a = wire(&[0, 1], &actors).unwrap();
    let b = wire(&[1, 2], &actors).unwrap();
    assert_eq!(deliver(&a, &mut actors, || 6), [Admitted, Admitted]);
    assert_eq!(deliver(&b, &mut actors, || 7), [Admitted, Admitted]);
    assert_eq!(deliver(&a, &mut actors, || 8), [Admitted, Full]);
    assert_eq!(actors[1].queue, [6, 7]);
}

#[test]
fn a_failed_turn_delivers_nothing_it_admitted() {
    let mut actors = vec![Actor::default(); 2];
    let mut turn = Turn::default();
    let report = broadcast(&[0, 1], &mut actors, &mut turn, || 1);
    assert_eq!(report, [Admitted, Admitted]);
    turn.fail(&mut actors);
    assert_eq!(deliver(&[0, 1], &mut actors, || 2), [Admitted, Admitted]);
    for actor in &actors {
        assert_eq!(actor.queue, [2]);
        assert_eq!(actor.numbers, [2], "the failed send leaves a gap");
        assert_eq!(actor.reserved, 0);
    }
}

#[test]
fn an_open_turn_holds_room_in_the_mailbox() {
    let mut actors = vec![Actor::default()];
    let mut open = Turn::default();
    for x in [1, 2] {
        assert_eq!(broadcast(&[0], &mut actors, &mut open, || x), [Admitted]);
    }
    assert_eq!(deliver(&[0], &mut actors, || 3), [Full]);
    open.fail(&mut actors);
    assert_eq!(deliver(&[0], &mut actors, || 3), [Admitted]);
    assert_eq!(actors[0].queue, [3]);
}

#[test]
fn an_await_commits_what_was_sent_before_it() {
    let mut actors = vec![Actor::default()];
    let mut turn = Turn::default();
    broadcast(&[0], &mut actors, &mut turn, || 1);
    turn.commit(&mut actors); // await
    let mut turn = Turn::default();
    broadcast(&[0], &mut actors, &mut turn, || 2);
    turn.fail(&mut actors);
    assert_eq!(actors[0].queue, [1]);
}

#[test]
fn overlapping_turns_arrive_in_commit_order() {
    let mut actors = vec![Actor::default()];
    let (mut first, mut second) = (Turn::default(), Turn::default());
    broadcast(&[0], &mut actors, &mut first, || 1);
    broadcast(&[0], &mut actors, &mut second, || 2);
    second.commit(&mut actors);
    first.commit(&mut actors);
    assert_eq!(actors[0].queue, [2, 1]);
    assert_eq!(actors[0].numbers, [2, 1]);
}

#[test]
fn a_target_that_ends_before_the_commit_receives_nothing() {
    let mut actors = vec![Actor::default()];
    let mut turn = Turn::default();
    assert_eq!(broadcast(&[0], &mut actors, &mut turn, || 1), [Admitted]);
    actors[0].life = Life::Ended;
    turn.commit(&mut actors);
    assert!(actors[0].queue.is_empty());
}

#[test]
fn a_reserved_slot_holds_mail_until_it_is_spawned_or_dropped() {
    let mut actors = vec![Actor {
        life: Life::Reserved,
        ..Actor::default()
    }];
    let targets = wire(&[0], &actors).unwrap();
    assert_eq!(deliver(&targets, &mut actors, || 1), [Admitted]);

    let mut spawned = actors.clone();
    spawned[0].life = Life::Running;
    assert_eq!(deliver(&targets, &mut spawned, || 2), [Admitted]);
    assert_eq!(spawned[0].queue, [1, 2]);

    actors[0].life = Life::Ended;
    assert_eq!(deliver(&targets, &mut actors, || 2), [Terminated]);
}

#[test]
fn topics_are_compared_by_variant_and_fields() {
    let mut actors = vec![Actor::default(); 3];
    let mut chat = PubSub::new(3);
    chat.subscribe(0, Topic::Room { id: 7 }).unwrap();
    chat.subscribe(1, Topic::Room { id: 8 }).unwrap();
    chat.subscribe(2, Topic::Lobby).unwrap();
    assert_eq!(
        chat.publish(Topic::Room { id: 7 }, 5, &mut actors),
        [Admitted]
    );
    assert_eq!(actors[0].queue, [5]);
    assert!(actors[1].queue.is_empty() && actors[2].queue.is_empty());
}

#[test]
fn subscribing_twice_delivers_once_and_survives_a_restart() {
    let mut actors = vec![Actor::default()];
    let mut chat = PubSub::new(1);
    chat.subscribe(0, Topic::Lobby).unwrap();
    actors[0].restart();
    chat.subscribe(0, Topic::Lobby).unwrap();
    assert_eq!(chat.publish(Topic::Lobby, 5, &mut actors), [Admitted]);
    assert_eq!(actors[0].queue, [5]);
}

#[test]
fn publishing_without_subscribers_is_an_empty_report() {
    let mut actors = vec![Actor::default()];
    let mut chat = PubSub::new(1);
    assert!(chat.publish(Topic::Lobby, 5, &mut actors).is_empty());
    chat.subscribe(0, Topic::Lobby).unwrap();
    assert!(actors[0].queue.is_empty(), "nothing is replayed");
    assert_eq!(
        chat.subscribe(0, Topic::Room { id: 1 }),
        Err("ResourceLimit")
    );
    chat.unsubscribe(0, Topic::Lobby);
    assert_eq!(chat.subscribe(0, Topic::Room { id: 1 }), Ok(()));
}

#[test]
fn one_full_subscriber_does_not_stop_the_others() {
    let mut actors = vec![Actor::default(); 3];
    let mut chat = PubSub::new(1);
    for id in 0..3 {
        chat.subscribe(id, Topic::Lobby).unwrap();
    }
    actors[1].queue.extend([1, 2]);
    assert_eq!(
        chat.publish(Topic::Lobby, 5, &mut actors),
        [Admitted, Full, Admitted]
    );
}
