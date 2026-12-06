# Theatre: bounded Ensemble/Director/Stage composition reference

This is complementary to the merged 28-case, 11-backend gate (#551) and tracks #552, not a second pub/sub contract. Run from repository root:

```sh
node models/theatre-pubsub-supervision-composition-v1.mjs
```

Bounds: two subscribers, one authorized publisher, one topic, capacity one, at most two successful publications, two actor incarnations and one restart per actor. Seven reachability witnesses must occur. Enumerate all enabled and rejected operations from each reachable state until a fixed point, and check transition invariants. Six deliberate faulty model variants must fail.

Model decisions: membership does not imply subscription; local RELIABLE admission is all-or-nothing; rejected admission does not consume sequence; panic retires subscription and queue and creates independent CONTROL; restart requires the supervisor receipt and a fresh incarnation with no inherited membership. Empty fan-out is modeled as no-op, not a normative sequence policy.

Development JS engine result: 388 distinct states, 8,148 checked transitions, 7/7 reachability witnesses, 6/6 mutation detections. This is **BOUNDED_HOST_MODEL_ONLY**. It does not execute Node CI or a compiler guest. A state-space enumeration of this abstract model is not a proof of runtime implementation, actual concurrent memory ordering, scheduler fairness, deadlock freedom, remote delivery, payload ownership or restart-intensity time windows. It fences old actor generations, not old subscription handles within the same generation; separately require per-subscription epoch/capability tests for unsubscribe/re-subscribe. Authenticated CONTROL, authorization, and concrete allocation rollback remain implementation obligations.

Next guest integration: nested Supervisor/ActorGroup/Topic fixture, two explicit subscribers, one full queue, failed reliable publish with no partial admission, actor panic while DATA is saturated, CONTROL receipt, actor restart, stale old subscription rejected, fresh explicit join/subscribe, successful delivery, ordered shutdown. Require exact compiler/fixture blobs, real runner steps and actual guest output across every supported backend, or explicit normative unsupported profile.
