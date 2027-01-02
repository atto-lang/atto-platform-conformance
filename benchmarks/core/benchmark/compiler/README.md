# Local scalar migration pilot

Use only trusted, locally built launchers for pinned compiler revisions. The source launcher command shape is taken from the Rust backend's `tests/conformance.mjs`; native Wasm emission is based on `tests/constant_import_guest.mjs`; LLVM native emission is based on `ci/test_native_aot.sh`. These are command bindings, not claims that the current draft heads build successfully.

```sh
bash benchmark/compiler/run-scalar-pilot.sh constrained new-result-dir /absolute/java-launcher /absolute/attoc /absolute/atto-llvm
```

Requires Linux cgroup v2, GNU time/timeout, Node.js, readelf, sha256sum, and a preconfigured dedicated cgroup with two CPU quota and exactly 2 GiB memory. Set that profile externally; the scripts never modify the host controls. Verify effective ancestor limits, cpuset, swap, exclusive host allocation, toolchains and build provenance independently. `smoke` permits unqualified local host execution and never establishes a performance claim.

The scripts generate one shared source returning 42, run Java's combined source launcher, compile and execute actual Rust-emitted Wasm, compile and execute an LLVM native artifact, and record file digests and per-phase command observations. Java and LLVM use raw process status 42; the Wasm runner asserts the exact i64 value and zero panic code. Missing compilers, errors and timeouts cannot produce the final observation file. File digests alone do not authenticate the compiler tree or dependencies. GNU time RSS is maximum single-process RSS, not simultaneous process-tree RSS. The script does not distinguish all timeout/kill/exit collisions or measure whole-cgroup peaks.

This is one positive scalar case. No aggregate parity or speed comparison is authorized: Java's combined phase is not comparable to native compile-only phases. Next gates: negative source fixtures, independently pinned artifact provenance, dedicated process-tree resource accounting, warm runs, 10 or more interleaved repetitions, and actual exact-head compiler execution. Never export private source to another organization without an active, independently approved destination.

### Receipt comparison v2

Ratios require explicitly matching measurement phases (compile-only, link-only, compile-and-link, compile-and-run, or run-only) and process-tree peak RSS on both samples. A legacy receipt lacking a phase or resource metric is not comparable. GNU time maximum single-process RSS and cgroup charged memory peak are different metrics and cannot be substituted. The validator checks declared metadata only; it does not authenticate a runner or prove exclusive resources. No performance ratio is valid merely because this validator accepts synthetic records.
