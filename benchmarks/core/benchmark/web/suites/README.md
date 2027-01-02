# Three independent web benchmark suites

Status: integration in progress; no new Atto performance scores. Existing SharkBench
admission, official Axum harness and diagnostics remain authoritative for that suite.

| Suite | Upstream | Workloads |
|---|---|---|
| TechEmpower | https://github.com/TechEmpower/FrameworkBenchmarks | plaintext, json, db, queries, fortunes, updates, cached-queries |
| Observability | https://github.com/George-C-Odes/Observability-Benchmarking | cache-backed REST, platform/virtual/reactive comparison, instrumented load |
| SharkBench | https://github.com/sharkbench/sharkbench | periodic-table HTTP, actual upstream I/O and JSON |

## TechEmpower

Pin the archived upstream suite at commit `57d92fbec6f8fd7431bc77326dd0484e60c96e20` (tree verification still required).
See https://github.com/TechEmpower/FrameworkBenchmarks/wiki/Project-Information-Framework-Tests-Overview.
Implement the Atto adapter as a normal upstream framework entry and run upstream
validation for each test before timing. Proposed endpoints:

| Test | Endpoint | Required work |
|---|---|---|
| plaintext | /plaintext | HTTP routing, keep-alive, pipelining |
| json | /json | construct and serialize a fresh object per request |
| db | /db | random World row from real database |
| query | /queries?queries=20 | individually executed reads, 1–500 bound |
| fortune | /fortunes | all fortunes plus new row, application sorting, HTML escaping |
| update | /updates?queries=20 | individual reads, random updates persisted before reply |
| cached-query | /cached-queries?count=20 | upstream-defined cache population and lookup |

Database: use upstream PostgreSQL dataset, independently verify actual query counts
and persistence; never treat the HTTP probe as proof of database access. Classify
raw SQL vs ORM honestly. Disable compression and disk logging. Require Date and
Server headers. Implement pipelining and full upstream validation, including
Fortunes and cached queries, before claiming those workloads.

On a dedicated isolated host, with the reviewed upstream checkout and an installed
Atto framework adapter, use upstream documented `tfb --test <adapter> --type json`
(and equivalent official test types); consult the pinned checkout's CLI and
verification docs before selecting flags. No adapter is registered by this PR.

## Observability Benchmarking

Methodology: https://george-c-odes.github.io/Observability-Benchmarking/docs/benchmarking
Pin upstream commit `b422018e8b63d09a719f57418081d57ef470f718` (tree verification still required). The Vert.x `CacheProvider` prepopulates ALL configured entries in descending order and uses one-day expiry after write; `ServiceConfig` defaults to 50,000 (Compose overrides must be recorded). `HelloService` reads hot key `1`. `HelloRoutes` returns a JSON string with framework-specific prefix, exposes `/ready` with `UP`, increments a request counter, and supports nonblocking `sleep` seconds plus optional `log`. Do not replace the cache lookup with a constant. Match the resolved Compose configuration rather than stale prose. Match
2 vCPU / 2 GB limits, Docker network, keep-alive, no TLS, and the upstream
wrk2 load profiles. Capture OpenTelemetry metrics, logs and traces plus profiling
via the same Grafana stack. Use the source configuration rather than conflicting
example rates in prose. Keep no-telemetry diagnostics separate.

Register the Atto service in upstream Compose and benchmark-target configuration.
Verify cache behavior and telemetry at collection boundaries, then use the
upstream orchestration and load generator. Record actual offered/achieved rate,
latency distribution, errors, CPU, peak RSS, image size and startup time.
The upstream service is not yet registered and the telemetry parity gate remains open. The loopback response probe checks independently expected framework-specific JSON strings and readiness; it cannot certify cache operations, expiry, optional parameters or telemetry.

## SharkBench

Reuse ../sharkbench/ and its existing guest, upstream harness, and diagnostic
workstreams. No changes to the pinned workload or result classification.
Do not replace upstream HTTP with a cache, synthetic response, or host-only app.

## Common qualification

Use real compiled .atto business logic. JVM first, then GraalVM native, .NET
JIT/NativeAOT, LLVM, Forge/Cranelift, Rust, Wasm and JS where supported; label
unsupported modes blocked. Record application/compiler/upstream commits and tree
hashes, dependency locks, image digests, hardware, limits, load and telemetry
settings, build commands and raw output. Require at least three measured trials
with matched baseline, same host, warmup and rotated order; report each trial.
Do not combine scores across suites, or promote shared CI timing to a leaderboard.

The adjacent Python probe is an intentionally limited HTTP correctness preflight
for TechEmpower, not a load generator or upstream admission. It only connects to
127.0.0.1. Run `python3 tfb_preflight.py --self-test` or
`python3 tfb_preflight.py --port 8080 --database` against a local test adapter.
No database mutation is triggered by this probe.
