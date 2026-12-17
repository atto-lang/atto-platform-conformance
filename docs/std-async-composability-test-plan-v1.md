# std.async conformance target v1

Status: NOT_EXECUTED; test plan only. Depends on atto-lang/atto-spec#905 and #906. Use canonical syntax from accepted spec, not invented examples.

| ID | Scenario | Oracle |
|---|---|---|
| A01 | Task and actor futures joined | correct ordered results |
| A02 | all_settled with failure | all outcomes retained |
| A03 | parallel_limit deferred jobs | peak active <= limit |
| A04 | map_limit ordered output | input order preserved |
| A05 | invalid limit | typed rejection |
| A06 | callback before/after completion | one delivery per registration |
| A07 | foreign duplicate completion | one terminal state |
| A08 | cancellation versus completion | one terminal state and cleanup |
| A09 | linear result callback plus await | reject duplication |
| A10 | cross-actor borrowed capture | reject |
| A11 | queue saturation | pending and active bounds |
| A12 | drain while active | not complete prematurely |
| A13 | close and submit | reject new work |
| A14 | channel to stream to Rx to actor | correct values and ownership |
| A15 | slow subscriber | bounded explicit overflow |
| A16 | switch_map cancellation | no stale delivery after defined boundary |
| A17 | deadline inheritance | no child deadline extension |
| A18 | scoped cancellation | no retained timers/subscriptions/locks |
| A19 | fused versus unfused pipeline | equivalent permitted observations |
| A20 | callback reentrancy | no internal-lock deadlock |

Run on java, rs, llvm, net, cranelift, wasm, js, forge, wasmtime in supported single/multi-thread profiles. Record exact head, guest command, actual steps, exit code and allocation evidence. Unsupported profiles must be explicit; no host-only or zero-step evidence promoted to VERIFIED. Related #2327.

## Callable effect color cases

| ID | Scenario | Oracle |
|---|---|---|
| A21 | ordinary map with non-suspending callback | accept |
| A22 | ordinary map with suspends callback | reject expected/actual color mismatch |
| A23 | declared suspends callback without await | reject |
| A24 | hidden transitive suspension in ordinary callable | reject |
| A25 | generic or alias erases suspension color | reject |
| A26 | interface override introduces suspension | reject |
| A27 | map_limit with suspends callback | accept |
| A28 | explicit non-suspending adapter to suspends slot | accept subject to spec |
| A29 | overload inference silently lifts suspends callback | reject |
| A30 | ordinary callable returns Future without suspending | preserve distinct return/effect contract; collection policy separately specified |

Use canonical suspends keyword, no async keyword. Include function/method references, lambdas, generic inference and indirect dispatch. NOT_EXECUTED.
