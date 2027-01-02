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

## JVM split

Clean builds on macOS arm64 used Oracle GraalVM 25.3.4.1, Java 25.0.4.1 and Maven. [Graal](graal-main-v1.json) matched 28/30 and [direct Java](java-main-v1.json) matched 20/30 on the original contract. Both conditional cases passed on Graal. The original task case assumes an ordinary function can start a suspending call implicitly. V2 creates a task explicitly and tests caller reuse separately.

Java uses StaticNominalAotCli and executes generated classes in a second JVM. Graal runs OresMain. No evidence of JIT compilation for a specific method is implied. The trial rows use incrementally rebuilt classes, including a local Graal integration based on 36ba98be59b89f895e4f49710581f3e4074685b7. Its commit is local only. It applies the Parser changes from Java e34ab6c00d and 172ec1668c, and the shared AST, evaluator and checker changes from Java 1b38c7bb0a. The shared implementation must flow through the Java repository before integration in Graal.

Both trials pass the task transfer, suspension and parent reuse cases. The Java trial still stops at strict width checking for collections and closures and at typed throw admission for catch. Each affects a positive and a negative case. Its task lowering is limited to CPU tasks returning a direct call with a scalar result.

## Other backends

Rust 1.100.1, Node 24.21.0, Clang 22.1.8 and .NET SDK 10.0.405 were used on macOS arm64. Cranelift uses the LLVM runtime revision recorded in its report. The .NET row measures managed execution. A number of .NET rejections have native diagnostic names that differ from the portable categories. Rust's browser frontend has limited nominal support. The separate nominal Wasm compiler gets through constructors and interfaces but lacks several suspension and closure forms. LLVM and Cranelift also reject the brace-form loop before ownership checking. The reports describe the listed revisions, including failures prior to pending fixes.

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
