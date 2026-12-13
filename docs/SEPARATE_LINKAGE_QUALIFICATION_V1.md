# Separate compilation and shared linkage qualification v1

**TARGET ONLY / NOT_EXECUTED.** Companion to [spec #717](https://github.com/atto-lang/atto-spec/pull/717), [incremental spec](https://github.com/atto-lang/atto-spec/blob/main/proposals/incremental-compilation-unit-boundaries-v1.md), and [CLI #61](https://github.com/atto-lang/atto-cli/pull/61). The existing foreign ABI scalar limits and guest evidence policy remain authoritative.

Use separately compiled provider and normal .atto consumer fixtures. Expected output values below are target observations, not reported results. Host C tests validate platform/toolchain plumbing only. Require positive paired controls for semantic negatives; reject unsupported syntax separately from actual diagnostic. Never execute an intentionally mismatched ABI.

| ID | Test | Required observation |
| --- | --- | --- |
| SL01 | C header scalar import and independent shared provider | guest returns 42 |
| SL02 | static provider, same consumer | same guest result |
| SL03 | Atto provider emitted independently | guest returns 42 |
| SL04 | app-only edit | unchanged provider object, guest returns 43 |
| SL05 | provider body-only edit, stable interface/ABI | provider rebuilt; dynamic consumer executable unchanged; authorized closure guest returns 43 |
| SL06 | same edit, static | provider rebuilt, consumer relinked; guest returns 43 |
| SL07 | public type/signature change | affected consumer retyped or rejected, no stale executable |
| SL08 | public effect/ownership change, identical machine representation | semantic invalidation |
| SL09 | changed calling convention/layout | incompatible ABI rejected before execution |
| SL10 | embedded inline body change | affected consumers invalidated |
| SL11 | specialized generic body change | affected specializations invalidated |
| SL12 | compile-time constant change | embedding consumers invalidated |
| SL13 | private unrelated unit edit | unrelated units reused with witnesses |
| SL14 | namespace membership/deletion | incremental equals clean admission |
| SL15 | formerly missing import becomes available | stale negative lookup not reused |
| SL16 | dependency lock or target change | stage-appropriate invalidation and fresh admission |
| SL17 | missing required shared dependency | documented startup/admission failure; no guest success |
| SL18 | missing required export | link/admission error |
| SL19 | different architecture | fail without executing artifact |
| SL20 | new library bytes without authorization | reject deployment even with same interface |
| SL21 | known compatible newly approved closure | same consumer executable may run new provider |
| SL22 | unsupported linkage target | explicit unsupported diagnostic, no fallback |
| SL23 | cache provenance unavailable | no trusted reuse |
| SL24 | failed/cancelled provider build | no partial publication |
| SL25 | mixed linkage | exact requested dependency modes, equivalent guest |
| SL26 | warm and cold builds | same guest results and negative diagnostics |
| SL27 | dependency cycle | reviewed SCC behavior or conservative rejection |
| SL28 | blocking/suspending foreign call in prohibited context | compile-time effect rejection |
| SL29 | change transitive dependency behind stable direct ABI | new closure admission, stage-correct invalidation |
| SL30 | attempted runtime load under startup-only profile | unsupported or reject, no silent mode switch |

Profiles: LLVM native, Forge, Cranelift, Rust native, Java JVM, Java Graal Native Image, .NET NativeAOT, Wasmtime, Rust/Wasm, JS/browser, embedded, HDL. Each starts NOT_EXECUTED; unsupported must be evidenced for requested profile, not assumed from name. AOT and zero-GC claims are independent of linkage. Native ELF, Mach-O and PE are separate target/toolchain receipts.

Receipt fields: exact compiler and source tree, fixture IDs and digests, interface and ABI witnesses, artifact/dependency digests, toolchain, target, actual compilation/link/guest commands and nonzero steps, exit codes/stdout/diagnostics, actual rebuild counts and pre/post artifact hashes. Include paired clean and incremental outcomes; record deployment admission as separate from compiler reuse. Measure cold/warm time with same optimization, hardware, concurrency and cache conditions; separate linker time, startup, output/closure size and RSS. Report median and distribution over repeated runs, not just fastest trial. No required universal speedup. No host-only, source-free, skipped or zero-step evidence promotes guest status.

## Related bounded host model (not guest evidence)

[LLVM #2244](https://github.com/atto-lang/atto-source.llvm/pull/2244) adds an executable three-unit dependency planner and a reverse-order fixed-point reference. Exact local tested blob `3c880e6abf2aece2cae1b155dd4441832c5e590d`: GCC optimized and Clang ASan/UBSan passed 46,656 configurations and 373,248 abstract approval masks per run. It exercises the planning portion of SL05, SL06, SL08, SL10, SL13 and SL29, not actual guest behavior or authorization. All profile statuses remain NOT_EXECUTED. Model assumes classified changes and a fixed ordered DAG; no cycles, arbitrary graphs, or real artifact admission proof.

## Scalar interface descriptor host matrix

LLVM [#2244](https://github.com/atto-lang/atto-source.llvm/pull/2244) locally executed the fixed-symbol Linux x86-64 Clang AST/type-witness descriptor matrix (52 positive signatures, 17 negative, deterministic regeneration and distinct SHA-256 fingerprints within the matrix; exact tested Git blob `151656b2938ff5b74766f706d80f553626fc8fc0`). Useful host evidence for SL01/SL07/SL09; no real Atto calls, bool/f64 interchange, deployment admission, cross-target ABI or final .attoi proof. Profile statuses remain NOT_EXECUTED.

## Native scalar call host reference

[LLVM #2244](https://github.com/atto-lang/atto-source.llvm/pull/2244) adds locally executed native C scalar shared-library reference fixtures: four GCC/Clang provider/consumer pairs plus Clang ASan/UBSan, 269 checks each (1,345 total); eight incompatible header signature rejections via two independent compiler toolchains. All 256 Boolean interchange bytes, i64 extrema, f64 signed zeros/infinities/NaN classification, mixed scalar and void calls checked. Exact tested blob `5a2daf425835b6d48e24617a5693e12916498b7c`. No actual Atto guest, canonical NaN wire payload, artifact admission or cross-target qualification; all guest statuses remain NOT_EXECUTED.

## Scalar signature encoding reference (HOST_ONLY)

[Spec #718](https://github.com/atto-lang/atto-spec/pull/718) now defines a bounded 14–79 byte scalar signature encoding, golden vector and Node reference. Local test blob `dd99edd26cf0961061c86763dff34940775aed6b` passed four test groups: 52 signatures, 2,704 pairwise identity comparisons, all truncations and 13,312 single-byte suffix negatives, invalid metadata and fixed byte/digest vector. Useful as a candidate SL07/SL09 stage witness only. Require independent compiler implementations, target-specific layout and actual guest evidence; all backend statuses remain NOT_EXECUTED. No final .attoi or cache authorization claim.

## Independent scalar codec and structural SMT verification

[Java #3700](https://github.com/atto-lang/atto-source.java/pull/3700) provides independent Java encoding/decoding and differential reference results against Node: 52 signatures, 420,864 byte substitutions (including unchanged values), 56,256 valid outcomes, 1,644 truncation and 13,312 suffix rejections; matching vector/outcome digests. Exact tested Java blob `f25cfd967dfdacf9fa740ce2662f021f5825fdea`. [Spec #718](https://github.com/atto-lang/atto-spec/pull/718) adds an SMT structural model (blob `641ead5e6e2aa7d1a7de3280afc0587102d42cc3`), six UNSAT and two SAT sanity controls locally. HOST_ONLY; no production compiler integration, full ABI admission, guest execution or backend promotion. Continue to require independent target implementations and actual guest evidence.

## Executed restricted LLVM guest and cyclic planner qualification

Exact LLVM [#2244](https://github.com/atto-lang/atto-source.llvm/pull/2244) public head `701908ffa2d3860c7bfcf1e12a5d563b6404f6f4`, tree `4b39fa482c0161c6950ab72398c28dce638e7464`: [stepful alternate run](https://github.com/zed-pkg-test/rust-app/actions/runs/49074105957/job/150954093730) built real LLVM18 compiler and executed the header-generated normal-parser fixed i64 guest. Shared provider update 42→43 retained consumer bytes; static provider required relink, missing grant/dependency/export controls passed. The existing static regression ran six groups, ten release/sanitizer guest executions, 26 no-IR rejection cases. This is narrow evidence for SL01/SL02/SL05/SL06/SL17/SL18, not full case admission (signed artifact authorization, general compiler header importing and all other profile requirements remain unverified). Do not promote full FFI v1 or other backends.

Native C++ codec parity [LLVM #2255](https://github.com/atto-lang/atto-source.llvm/pull/2255) and [Forge #1168](https://github.com/atto-lang/atto-source.forge/pull/1168): identical host fixture `0ea94934fce412d7683269e668aa8ab5294f65d9`, locally executed GCC and Clang O2 and Clang ASan/UBSan. 52 signatures, 420864 substitutions, 56256 accepted outcomes, 1644 truncations, 13312 suffixes per run; same reference digests as Java/Node. No native compiler integration implied.

`tests/cyclic_linkage_model.cpp` (exact locally tested blob `aec7edf5f38c23b16a25788fa33d221c59bde4ba`) compares a monotone worklist to an independent direct-rule fixed-point oracle. Exhausts 4^6 directed edge assignments (including cycles) and 5^3 seed assignments, 512000 plans and 4096000 abstract approval masks per run, plus three named cycle controls. GCC/Clang O2 and Clang ASan/UBSan all passed. Four stages per unit: deployment, link, compile, uncertain; stage promotion edges U→C→L→D, deployment propagates across dependency edges, static link changes propagate relinks, unknown link changes propagate uncertainty, uncertainty propagates conservatively. A shared-only provider rebuild can leave compatible consumers untouched while all transitive closures require re-admission. Worklist termination follows because each iteration removes one previously unprocessed state and a state is enqueued only once; for N units at most 4N states. The least closure contains seeds, is closed under each edge, and is a subset of every closed superset by induction on discovery. This abstract argument and bounded test do not prove actual compiler witnesses, arbitrary multi-edge inputs, link-order feasibility of cyclic libraries, or deployment authorization enforcement. SL27 planner work only; actual cycles must have a reviewed SCC linking policy or reject.
