# Integer actor startup across Atto compilers

The [startup and restart contract](https://github.com/atto-lang/atto-spec/pull/1394) separates inputs from state. The caller lists the values for each child. Expressions run once in written order and bind by name. A change to a caller variable cannot change the captured record.

```atto
let int step = 2;
val left = spawn Worker() with { init { step = step; seed = 40; } };
set step <- 9;
val right = spawn Worker() with { init { seed = 40; step = step; } };
```

In [snapshot.atto](snapshot.atto), each worker calls `self.take_init()` once in `on_start` and writes its own field through `self.handle_state`. The replies are 42 and 49. A failed startup cannot become ready. Ordinary spawn does not inherit parent variables, mutable state, supervision or configuration. Select a supervisor explicitly where the host supports one.

## What a restart must preserve

[restart.json](restart.json) supplies the schedule for [restart.atto](restart.atto). The child starts at 40, commits +4 and fails on 0. Its supervisor retains the original inputs for initialization of a new generation. The new generation restores 44 before accepting mail. The logical address stays valid, the failed delivery is discarded, queued +2 and +3 remain in order, and a later +1 goes to the recovered child. The replies must be **44, 46, 49, 50**.

The native [C and LLVM guest](scalar/recovery.atto) uses checked overflow after an intermediate write to test rollback. It queues all five messages from main. The [runner](scalar/recovery.py) compares the output with the spec trace. Only a live host can check a send after readiness and inspect the generation. Java exercises that lifecycle separately.

## Direct suite

[revisions.json](revisions.json) records the commit and tree for each checkout. CI fetches each public revision into a new directory and fails on an identity mismatch. Run the commands below from `harness/compiler-parity` and select a new path for each checkout. Only run these tests with trusted sources since they execute native programs.

```sh
node actor-init/check.mjs
python3 actor-init/native.py --fetch --root /tmp/atto-startup-direct
python3 actor-init/native.py --fetch --root /tmp/atto-startup-c-llvm --targets spec c llvm
```

Without `--fetch`, the runner uses sibling repositories or `--root PATH` with short directory names like `js`, `spec` and `java`. It prints any differing local revisions. Selecting `rs` includes both Wasm hosts. The spec check compares four shared files byte for byte. Java compares the source fixtures and rejection table. The common checker exercises all 15 rows of [reject.tsv](reject.tsv), invalid state access and capture by value.

| Target | Evidence and limits |
| --- | --- |
| [Java](https://github.com/atto-lang/atto-source.java/pull/4464) | JUnit covers named inputs, explicit supervision, queued mail, rollback, replacement, accounting and upgrades. Named inputs require synchronous startup. Named checkpoints require integer state. Actors without named inputs can still suspend during startup. |
| [C](https://github.com/atto-lang/atto-source.c/pull/32) | Checked C11 with a serial FIFO. The pinned shared LLVM frontend predates state blocks, so the harness changes just the field declaration to the earlier spelling. |
| [LLVM](https://github.com/atto-lang/atto-source.llvm/pull/3040) | Shared typed frontend, Wasm and native pthread dispatch. Checked overflow recovery is opt-in for local unticketed messages. Linux x86-64 also exercises direct executable generation. |
| [Forge](https://github.com/atto-lang/atto-source.forge/pull/1373) | Stage-0 receiver and supervised scalar host restore committed fields after overflow. The host supplies startup slots in schema order. |
| [Cranelift](https://github.com/atto-lang/atto-source.cranelift/pull/1171) | Scalar JIT with named host arguments, generation replacement and committed field recovery. AOT remains unverified. |
| [JS](https://github.com/atto-lang/atto-source.js/pull/1428) | The worker and actor group factories test guarded scalar state through the tenant routing API. Public group transport has no supervision guarantee. |
| [Rust](https://github.com/atto-lang/atto-source.rust/pull/44) | A nonescaping, single-use initialized worker is fused into scalar SSA. One reply, no general scheduler. |
| [.NET](https://github.com/atto-lang/atto-source.net/pull/1294) | Generated C# runs the snapshot and isolated variants. NativeAOT remains unverified. |
| [RS](https://github.com/atto-lang/atto-source.rs/pull/2411), [browser](https://github.com/atto-lang/atto-runtime.wasm/pull/1120) and [Wasmtime](https://github.com/atto-lang/atto-source.wasmtime/pull/146) | Compile each computed-input or sibling guest once and run those bytes through both hosts. The development hosts recreate a child from inputs on fault. Production sealed AOT and committed recovery remain open. |

## Compatibility suite

A separate job uses the historical emitters in the manifest's `compatibility` overrides. The common [frontend](frontend.mjs) checks the current fixtures and [loads each emitter](template/compile.mjs) by path. This narrow, closed-program test does not establish general source support.

```sh
python3 actor-init/native.py --compatibility --fetch --root /tmp/atto-startup-compat --report results.json
python3 actor-init/verify.py --root /tmp/atto-startup-compat --targets cranelift
```

The eight drivers check snapshot output `42|49`, changed arithmetic `49|42`, evaluation order `24042|49`, startup failure and isolation where supported. Only .NET runs the isolated case. Known capability rejections appear as `UNSUPPORTED`. The `fresh_recreation` case deliberately constructs a fresh child from seed 40 after every failure. It expects 44 followed by sixteen copies of 42 and checks the seventeenth failure against the limit. This case cannot count as committed recovery. The runner resolves Cargo and rustc in the same checkout so both honor its toolchain selection.

Use Python 3.10+, Python package `wasmtime==51.0.0`, Node.js 22, Clang with C11 and C++20, Cargo with the repositories' Rust toolchains, Maven with JDK 25, and the .NET 10 SDK. Leave Cargo output in each checkout's default target directory.

## Remaining targets

From the sibling checkout directory run `bash atto-platform-conformance/harness/compiler-parity/actor-init/probe.sh` (or pass --short with abbreviated directory names). This requires OCaml, Clang, GHC, Lean with Lake, Zig 0.17, Cargo and Node.js.

- CompCert, GCC, Haskell, Lean, MLIR, OCaml, QBE and Zig ship version-only scaffolds. The probe requires the explicit unsupported capability diagnostic and exit 2.
- Mini excludes actors. HDL tests grouped spawn rejection. Strict realtime rejects the fixture during verification.
- The self-hosted Atto bootstrap is unverified. Its scalar seed build stopped on the legacy shift syntax before actor admission could be tested.
