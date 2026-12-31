# ActorTargets and PubSub conformance candidates

**TARGET / GUEST NOT_EXECUTED** · [design](https://github.com/atto-lang/atto-spec/blob/main/proposals/actor-targets-v1.md), revised in [atto-spec #1207](https://github.com/atto-lang/atto-spec/pull/1207)

The source files are candidate fragments for future compiler runners. No
compiler accepts this syntax yet. For positive execution, embed wiring.atto or
cycle.atto in an authorized supervisor hook that propagates construction errors.
Use one Sensor or RoomView definition per case in a fresh package.

| Source | Required outcome |
|---|---|
| sensor.atto + wiring.atto | Two different actor classes that receive AlarmMsg both admit the message from one receive turn. Sensor records 2. |
| cycle.atto | The panel and the alarm reach each other. Neither runs a handler before it has its targets. |
| room-view.atto | Two instances subscribe to room 7. Publishing to room 7 reaches both and publishing to room 8 reaches neither. |
| restart-fields.atto | Send 5, then -1, then 2 under a restarting supervisor. It prints 5, 1, 7, 2. The result is the same after adding an empty init. |
| unmarked-list.atto | Reject the list at spawn and name `copy!` and `take!`. |
| taken-list.atto | Reject the second use of the list. |
| wrong-type.atto | Reject int for AlarmMsg at broadcast. |
| wrong-subscriber.atto | Reject subscribe in an actor that does not receive ChatEvent. |
| direct-state.atto | Reject the direct read and the direct write, and name `handle_state`. |
| serial-direct-state.atto | Reject both for a serial actor too. |
| direct-read.atto | Reject reading the target list. |
| nested-write.atto | Reject a broadcast inside a critical-write callback. |
| missing-effect.atto | Reject broadcast in a callable that does not declare state.read. |
| unused-report.atto | Reject a discarded DeliveryReport. |

Require a specific diagnostic at the offending operation and no executable
for each negative. Rejection of the new syntax alone means unsupported.
Also test an indirect broadcast under critical-read, a payload that is not a
fixed-size copyable value, a `val` field that init leaves unset, a slot spawned
twice, and 257 targets. Reject duplicate targets at construction without
publishing any part of the list.

## Runtime vectors

Use fresh recipients per row, held back from draining during admission. Queue
capacity is two. Number recipients by fixture identity, independent of runtime
handle or placement. Build lists before revoking, stopping or ending recipients.

| Case | Stimulus | Expected observations |
|---|---|---|
| Empty | No targets, payload expression increments a counter | One evaluation, both report counts zero, no enqueues |
| Stages | Separate runs with 1, 32, 40 and 256 targets in reverse order, send 7 then 8 | One evaluation per broadcast, all admitted, each target drains [7,8] |
| Mixed | Targets [5,2,3,1,4,0], prefill 2 with [10,11], end 3, stop 1, revoke and end 4, broadcast 9 | [Admitted,Full,Terminated,Closed,Denied,Admitted], count 6, admitted_count 2. Only 5 and 0 gain a 9. |
| Restart | Send 1, restart the target, send 2 | Both admitted. The target drains [1,2] in its new incarnation. |
| Shared | A targets [0,1], B targets [1,2]. Commit A(6), B(7), A(8) in that order | Final report [Admitted,Full]. Target 1 drains [6,7]. |
| Failed turn | Broadcast 1 to two targets, panic in the same turn, then broadcast 2 in a new turn | The first report is [Admitted,Admitted], and each target drains only [2]. |
| Reserved room | One turn sends 1 and 2 and stays open, another sender sends 3 | The third send reports Full. It is admitted once the first turn has failed. |
| Await | Send 1, await, send 2, panic | The target drains [1]. This follows the rule proposed as S-67 in atto-spec. |
| Overlapping turns | One turn sends 1 and stays open, another turn of the same actor sends 2 and commits, then the first commits | The target drains [2,1]. The sequence number of 1 is the lower one. |
| Slot | Send 1 to a reserved slot, then spawn into it. In a second run, drop the slot | First run handles 1 after init and on_start. Second run reports Terminated for the next send. |
| Second subscribe | Subscribe twice to one topic, once before and once after a restart, publish 5 | One delivery |
| No subscribers | Publish, then subscribe | count 0, and nothing is delivered later |
| Full subscriber | Three subscribers, the second one full, publish 5 | [Admitted,Full,Admitted] |
| Payload failure | Abort payload evaluation before the first attempt | No admissions, temporary storage released once |

Capture ordered slot attempts, report fields, sender and destination
incarnations and independent receive traces after explicit drain. Compare
each mailbox with the commit order of the turns that sent to it, without imposing global receive order. No retries, inline
receives or delivery to a later actor in the same slot. Test admission rollback under resource pressure,
teardown and restart with zero outstanding reservations. Record exact guest
source and compiler hashes, sealed AOT artifact, JIT-off runner steps and
cleanup counters per backend. Separate guest allocation evidence from host GC.

## Local reference checks

From this directory run

```sh
rustc --edition=2021 --test oracle.rs -o /tmp/actor-targets-tests
/tmp/actor-targets-tests
```

The Rust tests model bounded queues, reservation and commit, admission order, revocation, restarts,
reserved slots, topic keys, subscriptions, evaluation counts and wiring failures. They do not parse the
fixtures, simulate tenant authorization, prove cleanup or certify any guest.
The earlier [typed message oracle](https://github.com/ores-truffle-oreslang/oreslang-platform-conformance/pull/740)
covers sends and receives. This proposal adds a fixed target list and
per-slot admission semantics.
