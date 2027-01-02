# Named read lifetimes

A short read such as `inspect(item)` can infer its lifetime. When a function
may return a view of either of two inputs, callers need to know how long
that view is valid. The [lifetime chapter](https://github.com/atto-lang/atto-spec/blob/7ce15189e646173dbc8d80ec3b6c83fb43d8c4fa/spec/27-inferred-lifetimes.md)
defines the signature syntax.

- [Shared lifetime](fixtures/prefer.atto) permits both return origins. The view is valid only while both inputs remain available.
- [Distinct lifetimes](fixtures/left.atto) ties the result to the first input. [Returning the second input](fixtures/fail_origin.atto) must fail even though both have the same class.
- [Conditional](fixtures/conditional.atto) allows either branch to select the permitted root. [The opposite arm](fixtures/fail_arm.atto) cannot return the wrong root.
- [Long spelling](fixtures/long.atto) uses `lifetime!` for the same contract.

These bounded cases exercise private, synchronous, single-file functions
with direct returns of read-only input parameters. A caller uses a stable
local owner and reads an immutable integer field immediately. Stored views,
unrestricted generic returns, cross-module lifetime contracts, suspension
and actor transfer require separate proof. See also the broader
[implicit borrow corpus](../../fixtures/implicit-borrow).

## Run

On the Linux CI toolchain, run `bash ci.sh java`, `bash ci.sh llvm`,
`bash ci.sh cranelift` or `bash ci.sh net`. Each run checks out public sources
at the commits and trees in [compilers.tsv](compilers.tsv) and
[demos.tsv](demos.tsv). The workflow builds the selected compiler,
runs the lifetime examples and repeats the [ownership checks](../borrow-suspension).
The historical Java row uses the Truffle launcher at its pinned Java revision.
It exercises the JVM profile. Direct Java, Native Image, and the separate
Graal repository each require their own evidence under the
[execution profile rules](https://github.com/atto-lang/atto-spec/blob/75b0328df5/spec/11-conformance.md).
The other three drivers execute native binaries.

LLVM and Cranelift both link against the source runtime from the pinned
LLVM compiler tree. CI checks out the runtime separately and checks both
its commit and tree before building. When changing the runtime pin, replay
both native drivers, including the five application examples, the invalid
selectors and the suspension cases. The compiler and reference jobs run
separately so a failed checkout cannot produce a comparison result.

With a built compiler, use `bash verify.sh BACKEND PROGRAM [FLAGS...]`.
The driver must support `--check PATH` and `PATH`. Set `DEMO_ROOT` to a directory
containing clean checkouts named after the first column of `demos.tsv` to
include all five examples. Without that variable only the local controls
run. The checker requires four guest exits of 42 and eleven rejections
with status 1 and an expected diagnostic. An unrelated failure or missing
compiler cannot satisfy a negative test.

| Demo | Borrowed view | Guest exit |
|---|---|---:|
| Spin | Route or server body budget | 4 |
| stdio CLI | Next cursor with a stable tie break | 12 |
| Pingora | Earlier of idle and maximum age deadlines | 10 |
| Streaming graph | Last committed checkpoint across a barrier | 17 |
| NATS | Selected queue subscriber | 38 |

The guest exit values are computed from both selector outcomes. These are
standalone demonstrations. Full server, protocol, performance and independent
Rust ownership verification have their own suites.

## Independent comparison

The compiler first builds and runs the guests using its own checker. The
[runner](cross_check.py) collects decisions from both the check-only and
ordinary execution paths, plus compiler-generated ownership graphs. For
negative native programs it also calls the [emitter](verify_rejected_emission.py)
in a fresh directory and rejects even an empty output file or a single byte of
object output. The Java checks use the JVM, with the strict standalone profile
enabled for the five examples.

In CI, the compiler and reference jobs run on separate Ubuntu machines.
The compiler job never fetches the reference. It uploads a data-only bundle
of local decisions, output logs, rejection evidence and graph reports.
The compiler-stage manifest records the actual ordinary driver, direct exporter
command, original collection root, and native compiler artifact digest (checked
before and after collection). The receiving job checks the captured ordinary
commands against that manifest. It reconstructs each direct emission invocation
from the manifest and the pinned source and verifies the original output path,
exact integer status, empty artifact inventory and unchanged source. The
receiving evidence directory may be different from the collector's.
The [transfer checks](transfer.py) bind the bundle to the compiler and platform
commits and the exact source hashes. Only the receiving job's own fixture
inventory can name files. It rebuilds the source checkouts independently and
fetches no compiler. The single-command local reproduction runs both phases
in sequence on one machine.

Only the receiving job fetches and builds the pinned
[standalone reference](https://github.com/atto-lang/atto-borrow-checker.rs).
The external comparison stage runs its `source-contract` and `cross-check`
commands. No compiler invokes the reference. A missing, stricter or more
permissive graph verdict fails the job.

| Input per backend | Source files | Required evidence |
|---|---:|---|
| Ownership, transfer, suspension and control flow | 15 | Typed graphs and ordinary decisions |
| Four valid selectors, one moved input and five demo guests | 10 | Source contracts plus typed graphs and ordinary decisions |
| Binding, origin, escape and deferred-call errors | 11 | Independent source contracts plus the actual rejection |

The ordinary compiler diagnostic oracle distinguishes a move under a live returned loan from malformed lifetime syntax. The independent source-contract checker retains its historical E_LIFETIME_ESCAPE and E_LIFETIME_BINDING classifications. The same source hashes, process checks and direct native emission rejection checks apply to both categories.

The 36 sources include 16 executable guests and 20 rejections. For the 25
graph inputs the runner independently inventories 41 declared functions. Rust
checks the submitted graph and classifies each verdict. The 11 earlier errors
have no required typed graph and earn no graph coverage. Their compiler
diagnostics are checked at the available category granularity. For instance,
the compiler can report a lifetime error while the reference distinguishes
a bad binder from a wrong origin.

The shared nominal frontend makes the LLVM and Cranelift checks correlated.
This replay relies on the trusted external collector for command execution.
It does not independently inventory all typed operations or emitted
instructions, transfer positive native build artifacts for independent
inspection, prove interprocedural soundness, inspect a Java native-image
artifact or certify every backend under the
[complete checking requirement](https://github.com/atto-lang/atto-platform-conformance/pull/2535).
