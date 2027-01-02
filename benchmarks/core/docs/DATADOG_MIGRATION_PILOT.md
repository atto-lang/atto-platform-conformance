# Resource-constrained compiler benchmark pilot

## Scope
Extend the existing SharkBench project with a separate compiler/tooling workload; do not change its HTTP benchmark. Compare Java JVM cold and warm, GraalVM Native Image if available, Rust native, LLVM, Forge, Cranelift and .NET AOT as separately identified modes. Wasm compiler deployment and guest execution are distinct.

## Corpus and measurements
Use a versioned public synthetic corpus: 100, 1,000 and 10,000 files, fixed seed, fixed module graph, valid programs and labeled rejection cases. Include leaf edit, public signature edit, delete/rename and no-op. Pin compiler head/tree, corpus digest, toolchain, flags and runner image; no network in timed phase. For each mode on the same machine run cold fresh processes and warm persistent sessions separately, interleave baseline and candidate, at least 10 repetitions. Record elapsed wall time, CPU seconds, peak process-tree RSS, exit status, output/diagnostic digest and artifact bytes. Enforce 2 CPU and 2/7 GiB profiles, record actual limits, and distinguish OOM, timeout, unsupported and not executed.

## Acceptance
Correctness gate precedes timing: same declared target semantics, stable expected rejection spans, identical source and equivalent flags. Never compare syntax-only and full semantic builds. Publish raw observations, median, p95 and spread with hardware details; no speed claim from hosted CI alone. First milestone: implement runner and generated corpus, then measure Java JVM vs Rust native on one controlled host. No measurement claimed here.
