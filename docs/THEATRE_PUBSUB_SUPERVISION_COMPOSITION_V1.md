# Theatre: bounded Ensemble/Director/Stage composition reference

This is complementary to the merged 28-case, 11-backend gate (#551) and tracks #552, not a second pub/sub contract. Run from repository root:

```sh
node models/theatre-pubsub-supervision-composition-v1.mjs
```

Bounds: two subscribers, one authorized publisher, one topic, capacity one, at most two successful publications, two actor incarnations and one restart per actor. Seven reachability witnesses must occur. Enumerate all enabled and rejected operations from each reachable state until a fixed point, and check transition invariants. Six deliberate faulty model variants must fail.

Model decisions: membership does not imply subscription; local RELIABLE admission is all-or-nothing; rejected admission does not consume sequence; panic retires subscription and queue and creates independent CONTROL; restart requires the supervisor receipt and a fresh incarnation with no inherited membership. Empty fan-out is modeled as no-op, not a normative sequence policy.

Development JS engine result: 388 distinct states, 8,148 checked transitions, 7/7 reachability witnesses, 6/6 mutation detections. This is **BOUNDED_HOST_MODEL_ONLY**. It does not execute Node CI or a compiler guest. A state-space enumeration of this abstract model is not a proof of runtime implementation, actual concurrent memory ordering, scheduler fairness, deadlock freedom, remote delivery, payload ownership or restart-intensity time windows. It fences old actor generations, not old subscription handles within the same generation; separately require per-subscription epoch/capability tests for unsubscribe/re-subscribe. Authenticated CONTROL, authorization, and concrete allocation rollback remain implementation obligations.

Next guest integration: nested Supervisor/ActorGroup/Topic fixture, two explicit subscribers, one full queue, failed reliable publish with no partial admission, actor panic while DATA is saturated, CONTROL receipt, actor restart, stale old subscription rejected, fresh explicit join/subscribe, successful delivery, ordered shutdown. Require exact compiler/fixture blobs, real runner steps and actual guest output across every supported backend, or explicit normative unsupported profile.

## Subscription epoch and credit refinement

Run `node models/theatre-subscription-credit-epoch-v1.mjs` (blob `247b24f7fdf2171918dae6ab607a2f9c9d4a5d7a`). One actor, two generations, two subscription epochs per generation, two total credits, at most one pending reservation. All 44 reachable states and 1,144 outgoing transitions checked in development JS; 12 reachability witnesses and five injected faults detected. The model checks stale same-generation and prior-incarnation read/reserve/commit/cancel/unsubscribe, saturation, cancellation and retirement credit conservation. Individual publication ticket reuse within the same subscription is not modeled; a production implementation needs unique ticket identities or an equivalent linear ownership protocol. Neither sequential reference establishes real concurrent runtime correctness or compiled guest parity.

## Individual publication tickets

`node models/theatre-publication-ticket-v1.mjs` (blob `6bf398d89833e55cde5d20967a95264d6220345b`) explores 71 states and 1,349 transitions, with twelve required witnesses and five fault mutations detected in the development JavaScript engine. Fixed actor generation, two subscription epochs, three monotonically allocated ticket ordinals per epoch, capacity two. Commit/cancel must match an outstanding ticket; stale or already settled tickets are no-ops; credits equal queued plus pending reservations; retirement releases both. Queue order in this model is commit order, not a normative guarantee of publication ordering under concurrent reservations. Production integration must independently prove sequence-order policy, generation and epoch identity, wraparound, concurrent linearization, and actual payload disposal. No production implementation or compiled guest evidence.

## Arbitrary-capacity SMT invariant

Exact blob `efad61d8e5c290c2bc1e3f12253406c6aab77e0d` executed locally through libz3: 5 UNSAT preservation checks and 3 SAT negative controls. For any positive mathematical-integer capacity, assuming valid starting counts and atomic guarded transitions, reserve/commit/cancel/read/retire preserve used = queued + pending and the capacity bound. This is arithmetic induction, not machine-integer overflow, ticket authority, memory ordering, fairness, or implementation refinement. Each backend must demonstrate corresponding concrete guarded transitions, fixed-width safety, independent runtime and guest execution. Hosted solver gate uses the version that passed common-source #207.

## Overlapping publication and membership interleavings

Run `node models/theatre-reliable-fanout-interleavings-v1.mjs` (blob `85201712022654f7cebf6004f064178a5a57fc0b`). Development JavaScript execution: 3,336 states, 33,360 transitions, seven reachability witnesses, five mutation controls detected. Two publishers each initiate at most one publication, two capacity-one subscriber queues and one rejoin per subscriber. The proposed atomic admission boundary checks the current membership snapshot, retries internally on epoch change, and commits fanout or rejects without modifying the visible ledger. The sequential specification independently checks each completed publish at that explicit linearization point. Empty fanout and internal retry are candidate model choices, not new normative API decisions. Does not prove concrete runtime locks, concurrent memory ordering, allocation failure rollback, fairness, lock-free progress or an independent history checker; each backend must supply traces and refinement evidence.

## Director restart intensity

Run `node models/theatre-director-restart-intensity-v1.mjs` (blob `f2123c3bd906e0cc6a79470231fcb52a7c68ab84`). Development JS: 1,592 reachable states, 15,920 transitions, six required reachability witnesses, four detected mutants. Candidate one_for_one policy with two children, logical time 0..4, two restarts per sliding three-tick window and at most two restarts per child. Restart requires current-generation failure receipt; exhaustion escalates; stopped/escalated supervisors cannot revive children. Clock and failure receipt authenticity are assumed. This does not ratify a public restart-window duration or escalation API, nor prove production timers, teardown, child initialization, other strategies, nested supervisors or liveness.
