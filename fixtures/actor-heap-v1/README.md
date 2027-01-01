# Actor heaps v1

26 whole programs that show whether an actor keeps its own memory, as [chapter 27](https://github.com/atto-lang/atto-spec/blob/main/spec/27-actor-heaps-stacks-and-hot-upgrade.md) of the specification requires. Every compiler runs the same programs and has to print the same lines.

They check what a program can see: that values stay right while receives wait, overlap, fail and reuse memory. They do not check where a backend stores a value. Each backend has its own tests for that.

`cases.json` holds every source file as a list of lines, because the repository is over its tracked-file limit. For each case:

| Field | Meaning |
| --- | --- |
| `rule` | Section and rule of chapter 27 |
| `result` | What `main` returns |
| `stdout` | The lines it prints. `repeat` is the short form for one line many times |
| `order` | `any` when actors may print in any order |

Six cases start with `core-`. They use only `int` mail, scalar and `String` state, text and `int` arrays, in the syntax that all compilers share. The others also use classes, enums, interfaces, `Option`, `Result`, arrays in the state, and restarts.

## Running a backend

```sh
node run.mjs dotnet.mjs ATTO_SOURCE_NET COMPILER_DIR RUNTIME_DIR [RUN_DLL]
node run.mjs native.mjs llvm ATTO_LLVM ATTO_SOURCE_LLVM [CARRIERS] [SANITIZE]
node run.mjs native.mjs cranelift ATTOC_CRANELIFT ATTO_SOURCE_LLVM [CARRIERS] [SANITIZE]
node run.mjs java.mjs LAUNCHER
node run.mjs rust-wasm.mjs ATTOC ATTO_LANG_GITHUB_IO/play
```

`scripts/compile-shared-program.sh` in atto-source.net says how to build the two .NET directories. `LAUNCHER` is any command that takes the arguments of `dev.oreslang.launcher.OresMain`. `RUN_DLL` is a command that runs a `.dll` on another .NET, such as a 32-bit one. `SANITIZE` is 1 for AddressSanitizer and `thread` for ThreadSanitizer.

Options come first: `--jobs N`, `--rounds N` to repeat each program, `--only NAME,NAME`.

The runner exits 0 when every case passes, 1 when a case fails and 2 when a compiler does not accept a program. Those cases are `not-executed`, never a pass.

`node --test tests/actor-heap-v1.test.mjs` checks the case file and the runner. It does not compile Atto.

## Results, 2027-01-01

| Backend | Commit | Pass | Fail | Not executed |
| --- | --- | --- | --- | --- |
| .NET | `26ec1409b` | 26 | 0 | 0 |
| LLVM | `e833d421f1` | 24 | 0 | 2 |
| Cranelift | `a8dd8f4c`, runtime `e833d421f1` | 24 | 0 | 2 |
| Java | `77395662f3` ([atto-source.java#4301](https://github.com/atto-lang/atto-source.java/pull/4301)) | 12 | 0 | 14 |
| Rust/Wasm | `71fa83e9` ([atto-source.rs#2570](https://github.com/atto-lang/atto-source.rs/pull/2570)) | 6 | 0 | 20 |
| Graal | | | | NOT_EXECUTED |

Java ran on Linux arm64 with the JIT off, 10 rounds. The others ran on macOS arm64. The six `core-` cases pass on all five.

Repeated runs on Linux, each with the same result as in the table:

| Backend | Machines | Runs |
| --- | --- | --- |
| LLVM and Cranelift | x64 and arm64 | 30 rounds each on 1, 4 and 16 threads; 5 rounds with AddressSanitizer; 5 rounds with ThreadSanitizer |
| .NET | x64 and arm64 | 20 rounds |
| .NET | 32-bit ARM | 5 rounds |

Why programs are not executed:

- **LLVM and Cranelift** do not accept `waiting-owned-objects` (an `await` there) and `waiting-interfaces` (`mtd` in a class that implements an interface).
- **Java** does not accept arrays in the state, inverted classes, `enum` mail with fields, or an actor that uses a function or type from its own file.
- **Rust/Wasm** does not accept `String`, `enum` or class mail, arrays in the state, or `process.sleep_async`.

## Not covered

Heap limits (`maxHeapBytes` and the limits of supervisors), tenants, hot upgrade, and garbage collector use. LLVM allows 1,048,576 elements in one array, so the largest array here has 1,000,000.
