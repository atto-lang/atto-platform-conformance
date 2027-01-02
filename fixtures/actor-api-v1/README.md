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

## Actor timers

The shared timer guests use serial general actors with explicit
`ActorMail<int>`. Each schedules mail to itself. `send_after(ms, message)`
and `send_every(ms, message)` return a handle. `set_timer(name, ms, message)`
replaces a named one-shot. `cancel_timer(nameOrHandle)` reports whether
a live timer was found. `set_receive_timeout(ms, message)` installs a one-shot
inactivity timer reset by other receives. A receive of 42 ends the actor.
The compiler rejects a mismatched mail type or non-string timer name.

The Node Wasm runner supplies a bounded parking operation. The standalone
serial implementation drives pending timers of the actor awaited by get_done.
This does not exercise concurrent or background delivery on that host.

Build the compiler in each matching checkout. Use absolute paths. The LLVM
and Cranelift runners need the native CLI runtime in the LLVM checkout.
Set CC to a compatible clang for LLVM IR. For .NET use the SDK 10 compiler
and runtime directories described in scripts/compile-shared-program.sh.
The Java runner uses Maven and compares the checked-in guest input copies.

```sh
node bin/run-actor-api-v1.mjs java "$JAVA_CHECKOUT"
node bin/run-actor-api-v1.mjs llvm "$LLVM_CHECKOUT" "$LLVM_BIN" "$LLVM_CHECKOUT"
node bin/run-actor-api-v1.mjs cranelift "$CLIF_CHECKOUT" "$CLIF_BIN" "$LLVM_CHECKOUT"
node bin/run-actor-api-v1.mjs net "$NET_CHECKOUT" "$COMPILER_DIR" "$RUNTIME_DIR"
node bin/run-actor-api-v1.mjs rs "$RS_CHECKOUT" "$NOMINAL_WASM_BIN"
```

The runner reports local observations. Keep build provenance with the receipts.
An executable hash alone cannot establish the source used to build it. The
Rust entry compiles and executes standalone Wasm with Node. It makes no claim
about a browser or tenant VM. The native guests run with 1, 2 and 4 carriers.
These cases do not establish cancellation, deadlines, scheduler fairness or
general supervision parity.

## Completion mail

In a serial int receiver, `self.pipe_to_self(process.sleep_async(ms), 42, 99)`
queues 42 on success and 99 on asynchronous failure. The returned handle
can be passed to `self.cancel_timer` to withdraw delivery. Cancellation does
not promise to interrupt the underlying operation. Completion subscriptions
share the 64-entry timer limit. Native and Wasm fuse the direct sleep into
the mailbox wake. The shared guest exercises successful completion.

## Independent observations

A local mail reference exposes `logical_id()` and `incarnation()`. Only
compare these opaque integers within the same runtime. An in-place restart
changes the incarnation. A fresh spawn receives its own identity.

`val observer = ref.watch();` captures both values. The observer has the
same two accessors and `reason()` reports 0 while live, 1 on normal exit,
2 on failure, 3 after detaching or 4 when an in-place restart superseded
the observed incarnation. `observer.unwatch()` detaches a live observation
once. Other observers continue independently. `await observer.get_done();`
uses the target's existing terminal wait and failure semantics. A wait
already acquired remains valid after detachment. A restart by itself does
not settle that wait.

The shared case covers two independent observers, ordinary termination,
a late observer and invalid arity. The native root currently permits
65,536 watch allocations over its lifetime. Standalone Wasm supports a
single incarnation per actor.

## Runtime-local actor directory

A trusted shared mail actor can register one or more names with
`ref.register_name("worker")`. Each root has room for 256 entries and
names contain 1 to 128 UTF-8 bytes. Registration returns false on collision.
Only the registered actor reference can release the name using
`ref.unregister_name("worker")`. A name becomes reusable after termination.

`peer.lookup_name("worker")` uses the caller's existing reference as a type
witness. A successful result carries another reference of the same actor
type. Missing, terminated and differently typed entries return an error.
The shared fixture checks that even two declarations with identical
mail types cannot be confused.

## Typed behavior

A serial int mail receiver can select a fieldless enum value using
`self.become(Mode.Open)` and check it on subsequent turns with
`self.is_behavior(Mode.Open)`. These operations require one enum family.
A fresh actor has no selected value. The mode belongs to the current
incarnation and the handler still receives explicit ActorMail.

## Direct supervisor children

A suspending main can look up a declared direct child by literal name after
startup. This case exercises a single shared serial actor under a one_for_one
policy with braces, typed delivery and a normal watch result. It does not
exercise restart budgets, nested supervisors or grouped recovery.

## Supervised failure

Run bin/run-actor-api-v1.mjs with ATTO_SUPERVISOR_RECOVERY=1 and the usual
backend arguments. All five targets force division by zero during a temporary
child's receive. The watch must complete and report failure. A direct join
has its own error semantics.

LLVM, Cranelift, .NET and Wasm use in-place restart. The budget program
permits one restart in 60 seconds and checks that a second fault ends the
child. The expiry program waits past a 1 ms window and verifies that the
second fault restarts again, followed by a successful message and normal exit.
Java replaces the reference and escalates exhaustion to its supervisor.
Its replay tests use an injected clock at 9,999 and 10,000 ms with a 10 s
window. The temporary, escalation, independence and status-arity cases use identical source across all five.

The siblings case gives two transient children one restart between them.
A failure restarts Worker and leaves Store untouched. Store then fails inside
the same window. It must not restart. Java checks escalation to the root,
while the other four targets check the second child's terminal watch.

The root exposes Service.is_failed() in suspending main. A transient child
exhausting its allowance marks the supervisor failed and stops the remaining
direct children. With zero restarts the first failure exhausts the allowance.
A temporary child leaves the supervisor and its siblings live, including
when the configured allowance is zero. A status read takes no arguments.

## Group recovery

A fault in the middle child restarts all three transient actors under
one_for_all, or Worker and Sink under rest_for_one. Both selections charge
one restart. The four in-place targets verify the affected incarnations,
successful delivery after recovery and exhaustion on the next failure.
Java runs transientGroups with the same three-child topology and checks
replacement references, startup counts, delivery, and root escalation.
The tests check group membership and final outcomes. They do not establish
a simultaneous restart barrier or ordering between concurrent start hooks.

The cycles programs trigger sixteen consecutive recovery waves, checking
each child after every wave, then exhaust the budget on fault seventeen.
The one_for_all case switches the fault from Worker to Sink after eight
waves. The rest_for_one case keeps Store live. The first Worker watch
must keep its original terminal or replacement status. Java uses the same
fault schedule with a controlled clock in repeatedGroupRecovery.
