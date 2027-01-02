# Call-site ownership results

[Contract](../../contracts/call-site-ownership-v2.json) at ab1ffca3d6ff8107f51764550e0bfc79664d4afb. Each report records the exact compiler tree, source file blobs and per-case outcomes. A positive match requires execution with the expected result. A negative match requires a rejection in the expected category. A compiler rejecting a test for unrelated syntax or a missing feature still counts as a mismatch. The [runner](../../tools/ownership-contract/README.md) documents replay commands.

| Build | Commit | Executed correctly / 40 | Rejected correctly / 76 | Total / 116 |
| --- | --- | ---: | ---: | ---: |
| [Graal main](graal-main-v2.json) | [242b31b5030d](https://github.com/atto-lang/atto-source.graal/commit/242b31b5030df0015f3fe58f243ab7e4571f159a) | 37 | 68 | 105 |
| [Java main](java-main-v2.json) | [1ebf4dd5a5fd](https://github.com/atto-lang/atto-source.java/commit/1ebf4dd5a5fda9da1bf2c646d51cc35f025c9787) | 26 | 63 | 89 |
| [Graal local integration](graal-trial.json) | 047b8f0d1ecd | 40 | 76 | 116 |
| [Java #4376](java-trial.json) | [70ea3c05ba18](https://github.com/atto-lang/atto-source.java/commit/70ea3c05ba18bd3342d7c78700c406b2931d9d5c) | 37 | 73 | 110 |
| [LLVM](llvm.json) | [a1d5eca267b0](https://github.com/atto-lang/atto-source.llvm/commit/a1d5eca267b0afbccda186815b5e03d2f16c7f65) | 36 | 61 | 97 |
| [Cranelift](cranelift.json) | [bde953c5edb6](https://github.com/atto-lang/atto-source.cranelift/commit/bde953c5edb60227e5a3d1b7814477438754cbb9) | 37 | 62 | 99 |
| [.NET CoreCLR](net.json) | [fffab8898d5b](https://github.com/atto-lang/atto-source.net/commit/fffab8898d5b03faeeba8c4994daa786e5c041a7) | 38 | 4 | 42 |
| [Rust nominal Wasm](rs.json) | [96c5329777fa](https://github.com/atto-lang/atto-source.rs/commit/96c5329777fa79e8707779f1444fd6883f0e9d1c) | 36 | 61 | 97 |
| [Rust browser Wasm](rs-browser.json) | [2cd754a32ec8](https://github.com/atto-lang/atto-source.rs/commit/2cd754a32ec84a2fd5b3c0acd662a95bcd907868) | 0 | 19 | 19 |
| [Java main recheck](java-snapshot-v2.json) | [2d843408e2cf](https://github.com/atto-lang/atto-source.java/commit/2d843408e2cfa73683f4808ce53c7ea9d24ab551) | 26 | 63 | 89 |
| [Graal main recheck](graal-snapshot-v2.json) | [5ffb1c0c8c24](https://github.com/atto-lang/atto-source.graal/commit/5ffb1c0c8c24a0d0759f27b9507c0632c78c1526) | 37 | 68 | 105 |
| [Java local integration](java-current-merged-v2.json) | 5e8ff621346e | 40 | 76 | 116 |
| [Graal local recheck](graal-integrated-v2.json) | 45257b8d964a | 40 | 76 | 116 |
| [Java #4382](java-retention.json) | [7e912a596e50](https://github.com/atto-lang/atto-source.java/commit/7e912a596e505aec109e2fa50f375fcfe185b376) | 40 | 76 | 116 |
| [.NET #1525](net-trial.json) | [0b314290b0c2](https://github.com/atto-lang/atto-source.net/commit/0b314290b0c2227c27bff3e2d6328e8532eca6cc) | 40 | 76 | 116 |
| [Rust nominal #2628](rs-checked.json) | [e9377b5cc553](https://github.com/atto-lang/atto-source.rs/commit/e9377b5cc553ce9ab913e1f370a37ec8e5101f34) | 37 | 74 | 111 |
| [Rust browser #2617](rs-browser-checked.json) | [892e70c1a041](https://github.com/atto-lang/atto-source.rs/commit/892e70c1a0410e37f93b0f6ae81ff74aab2e50a5) | 0 | 31 | 31 |
| [LLVM #2985](llvm-checked.json) | [1c69486402be](https://github.com/atto-lang/atto-source.llvm/commit/1c69486402be14c45f8bfadf496c4b582dae8e13) | 38 | 74 | 112 |
| [Cranelift #1405](cranelift-checked.json) | [ff57b33e4c49](https://github.com/atto-lang/atto-source.cranelift/commit/ff57b33e4c49e83af47450e7737209089732dc58) | 39 | 75 | 114 |

## JVM split

Clean builds on macOS arm64 used Oracle GraalVM 25.3.4.1, Java 25.0.4.1 and Maven. [Graal](graal-main-v1.json) matched 28/30 and [direct Java](java-main-v1.json) matched 20/30 on the original contract. Both conditional cases passed on Graal. The original task case assumes an ordinary function can start a suspending call implicitly. V2 creates a task explicitly and tests caller reuse separately.

Java uses StaticNominalAotCli and executes generated classes in a second JVM. Graal runs OresMain. No evidence of JIT compilation for a specific method is implied. Java #4376 used an incremental build. Java #4382 passed a clean build. The clean Graal integration reproduced the incremental report byte for byte. The integration is based on 36ba98be59b89f895e4f49710581f3e4074685b7. Its commit is local only. It applies the Parser changes from Java e34ab6c00d and 172ec1668c, and the shared AST, evaluator and checker changes from Java 1b38c7bb0a. The shared implementation must flow through the Java repository before integration in Graal.

The Java and Graal integrations pass the task transfer, suspension and parent reuse cases. The earlier Java #4376 build stopped at strict width checking for collections and closures and at typed throw admission for catch. [Java #4382](https://github.com/atto-lang/atto-source.java/pull/4382) covers all six additional cases including pop/unwrap, caught prelude errors and returned integer callbacks capturing an owned object. This does not establish arbitrary closure support. Task lowering is limited to CPU tasks returning a direct call with a scalar result.

### Recheck after the default branches advanced

The original 30 cases still scored [20/30 on Java](java-snapshot-v1.json) and [28/30 on Graal](graal-snapshot-v1.json). Both Graal conditional cases still passed. The main recheck rows use the same revisions as these 30-case runs.

The second local Graal build preserves the new default-value field on Param while integrating the shared binding changes. The local Java build combines #4382 with the newer actor compiler. The first merge sent a direct call to a suspending function through the actor-only frame generator. The corrected integration keeps direct suspending entry points on the direct path. Local commit IDs identify unpublished trees and do not imply upstream adoption.

## Other backends

Rust 1.100.1, Node 24.21.0, Clang 22.1.8 and .NET SDK 10.0.405 were used on macOS arm64. Cranelift uses the LLVM runtime revision recorded in its report. The .NET row measures managed execution. At the baseline, a number of .NET rejections have native diagnostic names that differ from the portable categories. Rust's browser frontend has limited nominal support. The separate nominal Wasm compiler gets through constructors and interfaces but lacks several suspension and closure forms. The LLVM and Cranelift baselines also reject the brace-form loop before ownership checking. The reports describe the listed revisions, including failures prior to pending fixes.

The numbered rows measure pending changes independently. The Rust browser and nominal rows use different branches. The browser path cannot execute the nominal positive cases. Rust nominal still rejects suspending functions, task creation in ordinary functions and captures of objects. For native LLVM and Cranelift the original synchronous host could not link suspending entry points. The updated runner builds those programs with the native CLI runtime and checks process exit, while the synchronous host prints the result. Both numbered native rows execute transfer_across_suspension with exit 42. Both reject the task inside an ordinary function before checking parent reuse. LLVM also rejects the two object-capturing callbacks. Compare source and runner changes together when reading the native rows. The .NET trial retains the native diagnostic prefixes and adds the portable categories. All 181 managed suites and all 116 shared cases passed.

## Spin native execution

[Spin #50](https://github.com/atto-lang/atto-spin/pull/50) at 78c92b7115648e92a46e7daae334037d9b4fed11 passed seven checks. The [native Java job](https://github.com/atto-lang/atto-spin/actions/runs/53221703055/job/164813662379) compiled nine programs using Java AOT 9390ae864bef76596fdd8f55ab9884384a7ddc3f. Real HTTP tests passed at one and four root carriers. Each configuration passed eight shared and eight isolated guests. The [#49 HTTP probe](https://github.com/atto-lang/atto-spin/actions/runs/53219511369/job/164806548461) independently passed its own native run. Neither run establishes native execution for the pending Java compiler changes.

| Atto entry | Native binary identifier from the job |
| --- | --- |
| tests/server.atto | `111126e38b0becb18d638b109b7b6ef3e69e2b1b` |
| examples/mixed.atto | `1a5adc7e33ec5a7bd7924c4b157912726b8b5b89` |
| examples/render.atto | `5b3d50637c8426c03b40592d0af520bfd22eda00` |
| examples/unary_http.atto | `5061f56e718fc44631190f6c9c5abb3dc72d6a7e` |
| examples/serial_concurrent.atto | `953486d7c49b2163bef47801a4549ea2e72b38dd` |
| examples/pooled_http.atto | `af5d94ffac89b3ad838e446f3b84da7a86026bbb` |
| tests/sustained-pool-server.atto | `9c74aab559743c84d2bcafeb055c3b2f97110c26` |
| tests/load-server.atto | `6ee289257a355a112694a35afe015dd03280eed1` |
| tests/pooled-server.atto | `baa7b7e140d1235e4dc464102e86d77f19c8665f` |