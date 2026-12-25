# Atto Fabric control-plane qualification

Extends #2390 and #2341; proposed cases, all NOT_EXECUTED. Reuse existing runners and backend capability registry.

| ID | Stimulus | Required observable |
|---|---|---|
| FC01 | Join with revoked credential | No membership or placement authority |
| FC02 | Replay old incarnation renewal | Current membership unchanged |
| FC03 | Partition current durable owner | No second writer until storage and dispatch fence |
| FC04 | Resolve wrong protocol or tenant | Typed rejection, no payload delivery |
| FC05 | Concurrent reservations at quota limit | Total committed plus reserved resources bounded |
| FC06 | Tamper with cached AOT closure | Reject before mapping executable code |
| FC07 | Revoke capability between stage and activate | No registry publication |
| FC08 | Lose activation reply then retry operation ID | Same receipt or explicit expired/uncertain outcome, no duplicate activation |
| FC09 | Migrate while stale route remains cached | Stale owner rejects, stable logical ID preserved |
| FC10 | Reorder, delete and replay topology updates | Incremental output equals full recomputation at identical input frontier |
| FC11 | Repeated topology churn | Bounded retained graph/cache/queue memory |
| FC12 | Three independent machines, new AOT actor absent from host image | Unchanged host PIDs, unrelated actor progress, typed messaging, recovery and rollback preserving acknowledged writes |

Capture exact compiler/runtime/artifact hashes, machine identities, PIDs, authority epochs, receipts, memory high-water marks and runner step logs. Exercise native trusted shared/isolated and untrusted WASM lanes separately, single/multithread modes where supported. Host simulations do not qualify guest execution. Do not claim unsupported backends pass. AI author: OpenAI GPT-6.2 Sol.
