# Two-actor upgrade isolation v1

Candidate bounded safety model, extending #2046 and complementing #1863 and #1976. Actor-only replacement; ordinary function and module rebinding is not authorized. An actor's private implementation dependencies may travel with its generation.

Run `node formal/two-actor-upgrade-isolation-v1.mjs`. Authoring execution: 1,089 reachable states, 21,780 action attempts including stutters, seven negative mutations detected, six reachability witnesses. This is an abstract model, not backend evidence.

## Refinement obligations

| Abstract action | Runtime obligation |
|---|---|
| admit | Preserve stable logical actor identity; bounded ingress; retain queued message identity across commit/abort |
| freeze | Close DATA dispatch and new generation leases for this actor only; keep unrelated actor dispatch available |
| stage | Require physical quiescence; prepare migration without modifying the published heap |
| commit | One authoritative publication of generation, route and state; preserve queue and identity |
| abort | Leave old state, generation and accepted messages intact |
| complete | Authenticate exact actor, incarnation, generation and physical operation identity; cancellation alone is not completion |
| retire | Prove no remaining old code references, suspended frames, destructor/FFI leases or other physical debt |

For every backend, execute actual compiled actor code in the same OS process, recording stable logical identity, observed route epochs, state before/after, mailbox order, and sibling progress. Repeat for failed migration, stale completion and old-image retirement. Evidence must bind exact compiler head/tree and actual guest execution. Keep Java JVM/native AOT, LLVM, Forge, Cranelift, Rust, .NET NativeAOT, WASM, JS, HDL and embedded results NOT_EXECUTED until independently qualified; targets lacking hot-upgrade support must explicitly deny it.

## Limitations

Two logical actors, one upgrade attempt per actor, one accepted message per actor, one lease per actor, two epochs, one scalar state. Actor identity is implicit in the array index. Sequentially consistent atomic transitions; no real memory model, authentication implementation, repeated upgrade, multiple tickets, scheduler fairness, crashes, distributed routing, irreversible effects, real state schema or code loader. The seven mutants are single-transition alternatives from reachable baseline states, not proofs against arbitrary implementation bugs. No runtime refinement or guest parity is claimed.
