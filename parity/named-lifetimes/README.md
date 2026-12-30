# Named read lifetimes

A short read such as `inspect(item)` can infer its lifetime. When a function
may return a view of either of two inputs, callers need to know how long
that view is valid. The [lifetime chapter](https://github.com/atto-lang/atto-spec/blob/6c0d0d0c635c2bd10efd3206b806289c95d13928/spec/27-inferred-lifetimes.md)
defines the signature syntax.

- [Shared lifetime](fixtures/prefer.atto) permits both return origins. The view is valid only while both inputs remain available.
- [Distinct lifetimes](fixtures/left.atto) ties the result to the first input. [Returning the second input](fixtures/fail_origin.atto) must fail even though both have the same class.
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
Java uses the JVM. The other three drivers execute native binaries.

With a built compiler, use `bash verify.sh BACKEND PROGRAM [FLAGS...]`.
The driver must support `--check PATH` and `PATH`. Set `DEMO_ROOT` to a directory
containing clean checkouts named after the first column of `demos.tsv` to
include all five examples. Without that variable only the local controls
run. The checker requires three guest exits of 42 and nine rejections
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
