# Typed request and reply

These are executable Atto inputs. All backends must consume the same bytes.
Each positive guest returns 42. Any other value, a trap, an unrelated compiler
failure or an unexecuted case is insufficient evidence.

| Case | What the guest checks |
| --- | --- |
| typed-ask | A second request consumes the first reply. |
| correlated | Two outstanding requests use both spellings and await in reverse order. |
| stopped | A request to a retired target settles with a transport error. |
| deadline | A zero budget fails before admission. A later timed ask succeeds. |
| reject-timeout-type | The timeout must be an integer. |
| reject-timeout-positional | A second argument must carry the timeout_ms label. |
| reject-bare-handler | A handler must declare its ActorMail envelope. |
| reject-request-type | The actor accepts the declared request class. |
| reject-reply-type | The reply must match the UnaryRequest result type. |

The optional `timeout_ms` on `ask` accepts 0 through 2147483647.
Zero expires immediately. Out-of-range budgets return an error before
admission. A positive budget fences reply commit using a monotonic clock.
Timing out does not undo effects of a turn already in progress. The local
Wasm host executes a turn synchronously and checks elapsed time on return.
An omitted budget preserves the original request lifetime.

## Bounded local mail

Use `mailbox{capacity: 2, overflow: #reject}` inside the actor.
The declared capacity must be a literal in 1..1024. Repeating an option,
omitting an option, or selecting a dropping strategy is an error.
`try_send_result(message)` returns the admission result. An accepted
sequence starts at zero. Acceptance says nothing about handler completion.
Error codes are 1 for full, 2 for sealed, 3 for terminated and 4 for quota.
Java retains its boolean `try_send` compatibility method. The standalone
Wasm profile executes serial turns synchronously and does not expose a
concurrently saturated mailbox from main.

Build the compiler in each matching checkout. Use absolute paths. The LLVM
and Cranelift runners need the native CLI runtime in the LLVM checkout.
Set CC to a compatible clang for LLVM IR. For .NET use the SDK 10 compiler
and runtime directories described in scripts/compile-shared-program.sh.
The Graal runner uses Maven and compares the checked-in guest input copies.

```sh
node bin/run-actor-api-v1.mjs graal "$GRAAL_CHECKOUT"
node bin/run-actor-api-v1.mjs llvm "$LLVM_CHECKOUT" "$LLVM_BIN" "$LLVM_CHECKOUT"
node bin/run-actor-api-v1.mjs cranelift "$CLIF_CHECKOUT" "$CLIF_BIN" "$LLVM_CHECKOUT"
node bin/run-actor-api-v1.mjs net "$NET_CHECKOUT" "$COMPILER_DIR" "$RUNTIME_DIR"
node bin/run-actor-api-v1.mjs rs "$RS_CHECKOUT" "$NOMINAL_WASM_BIN"
sh "$FORGE_CHECKOUT/verification/build_actor_api_v1.sh" "$OUT"
node bin/run-actor-api-v1.mjs forge "$FORGE_CHECKOUT" "$OUT/forge-actor-api"
node bin/run-actor-api-v1.mjs wasm "$RS_CHECKOUT" "$NOMINAL_WASM_BIN" "$WASM_RUNTIME"
```

The runner reports local observations. Keep build provenance with the receipts.
An executable hash alone cannot establish the source used to build it. The
Rust entry compiles and executes standalone Wasm with Node. It makes no claim
about a browser or tenant VM. The native guests run with 1, 2 and 4 carriers.
These cases do not establish cancellation, deadlines, scheduler fairness or
general supervision parity.

Save each JSON result outside the checkouts and compare them in the order above.

```sh
node bin/verify-actor-api-v1.mjs graal.json llvm.json cranelift.json net.json rs.json forge.json wasm.json
```

The historical java argument still invokes the Truffle suite and now emits graal.
Direct Java requires separate evidence. Forge runs a single native carrier.
The Worker profile and standalone Node profile share the Rust compiler.
Every positive pair must have identical Wasm bytes. Only the deadline guest
imports a clock. The Worker receipt includes its runtime tree and admission
limits. These seven profiles represent six independent compiler checkouts.
