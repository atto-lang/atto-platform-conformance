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

Options come first: `--jobs N`, `--rounds N` to repeat each program, `--only NAME,NAME`, `--cases FILE` to run another case file.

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

## Execution cases

`execution-cases.json` has seven more programs, in the same format. Run them with `--cases execution-cases.json`. `rule` names the chapter of the specification.

| Case | What it shows |
| --- | --- |
| `default-receives-overlap` | Four receives of an ordinary actor are live at once. A value read before an `await` is out of date after it, so three of four additions are lost |
| `serial-receives-do-not-overlap` | The same program with the word `serial`. One receive is live at a time and no addition is lost |
| `serial-keeps-mail-order` | A serial actor finishes one message, also across `await`, before it starts the next |
| `default-guards-lose-nothing` | 16,000 additions inside `critical-write` are all kept |
| `runaway-recursion` | An actor that calls itself without end fails alone, restarts with its stored state and handles its next message |
| `runaway-recursion-large-frames` | The same with 230 numbers in each call |
| `serial-runaway-recursion` | The same with a serial actor |

Results, 2027-01-01, macOS arm64, 3 rounds (Java: each case run several times, not all in one pass):

| Backend | Commit | Pass | Fail | Not executed |
| --- | --- | --- | --- | --- |
| .NET | `59d350cf91` | 7 | 0 | 0 |
| LLVM | `b21dad6dc7` with [atto-source.llvm#2952](https://github.com/atto-lang/atto-source.llvm/pull/2952) | 7 | 0 | 0 |
| Cranelift | `6e3cfd61ac`, the same runtime | 7 | 0 | 0 |
| Java | `bdc72c7cdc` ([atto-source.java#4301](https://github.com/atto-lang/atto-source.java/pull/4301)), JIT off | 7 on a quiet machine | up to 5 on a busy one | 0 |
| Rust/Wasm | `96ef0a0c2d` | 4 | 0 | 3 |
| Graal | | | | NOT_EXECUTED |

- **LLVM and Cranelift** need [atto-source.llvm#2952](https://github.com/atto-lang/atto-source.llvm/pull/2952). Without it, `runaway-recursion-large-frames` ends the whole process on macOS, where a thread has 512 KiB of stack by default.
- **Java** stops waiting for queued mail 5 seconds after `main` returns and ends with exit code 1. On a busy machine that is too short, and the remaining mail is lost. Java `main` at `99e3df7c4a` also fails the three recursion cases on a quiet machine, because it does not restart a failed actor.
- **Rust/Wasm** refuses the three recursion programs when it compiles them (`E_ACTOR_STACK_RECURSION`).

These cases do not show that an ordinary actor runs on more than one thread, or that a serial actor always runs on the same thread.

## Not covered

Heap limits (`maxHeapBytes` and the limits of supervisors), tenants, hot upgrade, and garbage collector use. LLVM allows 1,048,576 elements in one array, so the largest array here has 1,000,000.
