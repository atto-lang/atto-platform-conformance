# Call-site ownership, version 3

All six paths passed [the same 200 programs](../../contracts/call-site-ownership-v3.json)
on macOS arm64. The first five rows account for 1,000 checks. Rust nominal Wasm
adds 200. These are pre-merge trials at the recorded revisions. Each report
includes the compiler tree, source blobs, diagnostic excerpts and exit values.

| Execution path | Compiler input | Executed correctly | Rejected correctly |
| --- | --- | ---: | ---: |
| [Java direct AOT](java.json) | [Java #4382](https://github.com/atto-lang/atto-source.java/pull/4382) d6699fcd7e | 70 | 130 |
| [Graal Truffle](graal.json) | eb276dc8dc with shared Java changes through 938decd21c | 70 | 130 |
| [.NET managed](net.json) | [.NET #1525](https://github.com/atto-lang/atto-source.net/pull/1525) 0b314290b0 | 70 | 130 |
| [LLVM native](llvm.json) | [LLVM #2985](https://github.com/atto-lang/atto-source.llvm/pull/2985) 3acd215a95 | 70 | 130 |
| [Cranelift native](cranelift.json) | [Cranelift #1405](https://github.com/atto-lang/atto-source.cranelift/pull/1405) 660443e65e | 70 | 130 |
| [Rust nominal Wasm](rs.json) | [Rust #2628](https://github.com/atto-lang/atto-source.rs/pull/2628) ea057bc0dc | 70 | 130 |

## What was checked

The contract blob is `956ddbd109d4b6b19670156b596d78a33dd452cb`. An independent
pass recalculated all 200 distinct source blobs, matched complete case ID sets,
checked recorded compiler and runtime trees, and compared each result with the
contract. Of the 130 negative cases, 60 require E_SIGNATURE, 63 require another
specific code and seven require rejection with no prescribed code. Source
locations and message text vary across frontends.

Java compiled classes and ran them in a separate JVM. Graal ran guest source
through Truffle. For .NET both the printed result and process exit matched.
Native synchronous hosts and Wasm printed the result and exited successfully.
Native CLI guests returned it as the process status. Portable negative cases
produced no output artifact. The first LLVM run hit two 180-second runtime
build limits. The reported full repeat allowed 900 seconds for linking and
reused runtime objects within the process. Guest deadlines were unchanged.

## Reproduction and scope

Use [the runner instructions](../../tools/ownership-contract/README.md) and
[the pinned workflow](../../.github/workflows/ownership-release.yml) from
`b3124aca5cd8b71cfb65ad47ec860e73b168a017`. Cranelift used the LLVM runtime
at `a1d5eca267b0afbccda186815b5e03d2f16c7f65`. The Graal report records a
local commit. Recreate it with [the integration script](../../tools/ownership-contract/integrate-graal.sh)
and compare tree `22ed2f0430eec46e48e06bd25583ba6c7bc641e6`. Commit timestamps
can vary. Shared source changes originate in Java. The direct Java emitter stays
in Java.

Local tools included Oracle GraalVM 25.3.4.1, .NET SDK 10.0.405, Rust 1.100.1,
Node 24.21 and Clang 22.1.8. The Rust browser profile, Java Native Image,
.NET NativeAOT, Spin HTTP workloads and subsequent task cancellation changes
are outside this contract run. The reports establish no merge or CI status.
