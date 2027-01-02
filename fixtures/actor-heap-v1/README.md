# Actor heaps v1

31 whole programs that show whether an actor keeps its own memory, as [chapter 27](https://github.com/atto-lang/atto-spec/blob/main/spec/27-actor-heaps-stacks-and-hot-upgrade.md) of the specification requires, and whether a failure undoes exactly the unfinished step, as rule S-67 of [chapter 18](https://github.com/atto-lang/atto-spec/blob/main/spec/18-runtime-guarantees.md) requires. Every compiler runs the same programs and has to print the same lines.

They check what a program can see: that values stay right while receives wait, overlap, fail and reuse memory. They do not check where a backend stores a value. Each backend has its own tests for that.

`cases.json` holds every source file as a list of lines, because the repository is over its tracked-file limit. For each case:

| Field | Meaning |
| --- | --- |
| `rule` | Section and rule of chapter 27, or the rule of chapter 18 |
| `result` | What `main` returns |
| `stdout` | The lines it prints. `repeat` is the short form for one line many times |
| `order` | `any` when actors may print in any order |

The five cases for S-67 were added on 2027-01-02. In four of them an `await` or a send comes before a failure: what is committed stays, also when the `await` had nothing to wait for. The chapter does not say whether `readch` and `writech` commit when they need not wait, so no case asks for it.

Six cases start with `core-`. They use only `int` mail, scalar and `String` state, text and `int` arrays, in the syntax that all compilers share. The others also use classes, enums, interfaces, `Option`, `Result`, arrays in the state, and restarts.

## Running a backend

```sh
node run.mjs dotnet.mjs ATTO_SOURCE_NET COMPILER_DIR RUNTIME_DIR [RUN_DLL]
node run.mjs native.mjs llvm ATTO_LLVM ATTO_SOURCE_LLVM [CARRIERS] [SANITIZE]
node run.mjs native.mjs cranelift ATTOC_CRANELIFT ATTO_SOURCE_LLVM [CARRIERS] [SANITIZE]
node run.mjs java.mjs JAVA JAVA_CHECKOUT
node run.mjs graal.mjs JAVA GRAAL_CHECKOUT
node run.mjs rust-wasm.mjs ATTOC ATTO_LANG_GITHUB_IO/play
```

`scripts/compile-shared-program.sh` in atto-source.net says how to build the two .NET directories. `RUN_DLL` is a command that runs a `.dll` on another .NET, such as a 32-bit one. `SANITIZE` is 1 for AddressSanitizer and `thread` for ThreadSanitizer.

Use the classpath from the corresponding pinned checkout. Run
`mvn -DskipTests compile dependency:build-classpath -Dmdep.outputFile=target/classpath.txt`
in that checkout. Pass `java` and the checkout root. The JVM starts from that directory so it finds
the matching native carrier library under `target/native`. Record the checkout commit alongside the results.

The [execution decision](https://github.com/atto-lang/atto-spec/blob/6b4dae81f8e736251bcd98c85d5127ed1c8413db/decisions/2026-12-31-backend-execution-modes.md)
requires separate results. Java uses ActorProgramAotCli once per source and starts
the generated class in a separate JVM each round. Graal checks and runs the source
through Truffle on the JVM with guest optimization disabled. Neither adapter
measures Native Image or an optimizing Graal runtime. The previous launcher-only
invocation cannot identify direct compilation and is no longer accepted.

Options come first: `--jobs N`, `--rounds N` to repeat each program, `--only NAME,NAME`.

The runner exits 0 when every case passes, 1 when a case fails and 2 when a compiler does not accept a program. Those cases are `not-executed`, never a pass.

`node --test tests/actor-heap-v1.test.mjs` checks the case file and the runner. It does not compile Atto.

## Results of the five S-67 programs, 2027-01-02

| Backend | Commit | Pass | Fail | Not executed |
| --- | --- | --- | --- | --- |
| .NET, Linux arm64 | `931fb49a` | 4 | 0 | `commit-select-value` |
| LLVM, Linux arm64 | `dd58f71b` | 3 | 0 | `commit-await-kept`, `commit-select-value` |
| Cranelift, macOS arm64 | `2ebe58e3` | 3 | 0 | `commit-await-kept`, `commit-select-value` |
| Java, direct compiler, Linux arm64 | `cf6cb7f0` | 1 | 0 | all but `commit-await-finished` |

Linux ran each program 3 times, macOS once.

## Historical results, 2027-01-01

| Backend | Commit | Pass | Fail | Not executed |
| --- | --- | --- | --- | --- |
| .NET | `26ec1409b` | 26 | 0 | 0 |
| LLVM | `e833d421f1` | 24 | 0 | 2 |
| Cranelift | `a8dd8f4c`, runtime `e833d421f1` | 24 | 0 | 2 |
| Java repository, legacy evaluator | `77395662f3` ([atto-source.java#4301](https://github.com/atto-lang/atto-source.java/pull/4301)) | 12 | 0 | 14 |
| Rust/Wasm | `71fa83e9` ([atto-source.rs#2570](https://github.com/atto-lang/atto-source.rs/pull/2570)) | 6 | 0 | 20 |
| Graal | | | | NOT_EXECUTED |

The legacy Java-repository run used the evaluator on Linux arm64 with the JIT off, 10 rounds. The others ran on macOS arm64. The six `core-` cases pass on all five.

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
