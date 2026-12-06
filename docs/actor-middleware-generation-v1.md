# Actor and middleware generation contract (proposed)
Sources: [Akka Typed interceptors](https://doc.akka.io/japi/akka-core/2.10.8/akka/actor/typed/BehaviorInterceptor.html), [Ractor runtime semantics](https://github.com/slawlor/ractor/blob/main/docs/runtime-semantics.md), [Actix recipients](https://docs.rs/actix/latest/actix/prelude/struct.Recipient.html), [Actix context](https://actix.rs/docs/actix/context/).

Reuse the existing actor middleware annotation, typed next/next_val and receive-only ingress contracts; this is an additional upgrade contract, not a competing API.
- Stable typed protocol reference; no retained implementation address across generations.
- Admit within mailbox capacity; application sends cannot bypass admission. CONTROL and supervision are separately scheduled, bounded, and not suppressible by application middleware.
- Atomically pin compatible actor and middleware generations at dispatch. Middleware replacement affects new turns only. Retain old code and pipeline state until all continuations and cleanup finish.
- Pause actor dispatch while admitting within capacity; quiesce in-flight turns before state migration and atomic publication. On migration failure retain old generation and queued messages. Cancel only after cleanup acknowledges quiescence; cancellation request alone cannot retire code.
- One continuation invocation per admitted request; no direct handler bypass; re-enter actor lane on asynchronous completion. Runtime owns terminal reply publication. Preserve ownership and sealed actor state. No guest interception of own panic.
- Theatre coordinates placement, version compatibility, migration fencing and rolling deployments; no implicit rollback of external effects.
- Startup failure, graceful stop and forced termination have distinct lifecycle outcomes. Guaranteed runtime cleanup is separate from best-effort user hooks.

## Cross-backend qualification
Each backend (java, llvm, wasm, forge, net, cranelift, rs, js, hdl, realtime, atto) must report actual compiled guest traces with exact source/compiler identity and PASS/FAIL/NOT_EXECUTED; unsupported profiles must fail closed. A host model is not guest parity evidence.
Required scenarios: actor-only upgrade, middleware-only upgrade with suspended invocation, combined upgrade, incompatible protocol, failed state migration, cancellation before and during drain, queued admission at capacity, duplicate continuation, stale completion, shutdown priority under load, idle migration with new admission, no direct receive bypass. Add concurrent real-runtime tests and cross-node fencing separately.

## Finite reference model
Run `node models/actor-middleware-generation-v1.mjs`. Two requests and two actor/middleware generations; 719 reachable states, 8628 transitions, successful upgrade witness, five deliberate mutations detected. Executed in JS isolate before commit; Node and exact-head CI not yet verified. No network, durable state, actual code unloading, state migration, concurrent memory model or liveness proof. Model cancellation is an abstract completed cancellation, not a cancellation request.
