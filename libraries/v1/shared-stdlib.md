# Shared standard library rollout evidence

All runs below used a macOS arm64 host. The JVM cases executed through
GraalVM 25.0.4. The LLVM cases compiled and linked against LLVM 20.1.8 and
Apple Clang, then ran the native guest. The Rust compiler used Rust 1.99.1
and executed the emitted Wasm in Node 24. The .NET compiler used SDK
10.0.405 and executed the emitted CIL on CoreCLR. The host checked the shared source
against the upstream Git objects before running the guest corpus. The results
include expected compiler diagnostics for the negative cases.

## Comparison pilot

The upstream [comparison source](https://github.com/atto-lang/atto-common-source/blob/ed0843e53922c4d7e46b52f2045d69b29e196516/stdlib/core/cmp.atto)
is Git commit `ed0843e53922c4d7e46b52f2045d69b29e196516`, tree
`5ca436ea32b2cccfad5801903dbec78d463d847c`, SHA-256
`b77cdfd25db31dd697a3961093c9767b8c64645b7089b1f2c99e63669970d379`.
Java and LLVM compile the same scalar comparison declarations with their
existing backend-specific extensions. Rust compiles the entire shared file.

| Target and execution | Compiler commit | Compiler tree | Corpus |
| --- | --- | --- | --- |
| JVM | `3544089c933f7a93a27d695a52f6affc1cf2358b` | `88999590d32e96c68929077b3f75edabe1bb7faa` | 18/18 |
| LLVM native | `ad196749550a0efb9771fb0cc702116fd6e7cecd` | `4349075d29d6cb780700ff7d390f94c337a52267` | 26/26 |
| Rust-generated Wasm | `4bc6ed01044682589f69cc4075f767fb7673c339` | `84f6600976a0850ee4a1e18e3289a5023f3ce4d7` | 17/17 |
| .NET CIL | `fe95162a62bb31d48d2ddf09a29c7f5e0bbfff11` | `a295653588ab7dc7fd5eddf59239791c3b74b9c2` | 4 executed, 7 rejected, 7 explicitly unsupported |

Review: [specification](https://github.com/atto-lang/atto-spec/pull/626),
[shared source](https://github.com/atto-lang/atto-common-source/pull/310),
[Java](https://github.com/atto-lang/atto-source.java/pull/3510),
[LLVM](https://github.com/atto-lang/atto-source.llvm/pull/2056), and
[Rust](https://github.com/atto-lang/atto-source.rs/pull/1819), and
[.NET](https://github.com/atto-lang/atto-source.net/pull/993).

The .NET run exercised the existing comparison exports through the normal
compiler registry and CIL runner. The full suite reported 129 checks and
zero failures with `TMPDIR=/tmp` for macOS domain-socket path length.

## Core, alloc and std expansion

The [shared source](https://github.com/atto-lang/atto-common-source/tree/1fc6ececd738482e89a21f5dcda261dff7cd6fac/stdlib)
is Git commit `1fc6ececd738482e89a21f5dcda261dff7cd6fac`, tree
`c3087d8a13a130086fb0f7f11e0485dce50d93db`.

| Target | Compiler commit | Compiler tree | Corpus and source digests |
| --- | --- | --- | --- |
| JVM | `dd326112452ef7acb49673da4459d4f36325aa14` | `030cd6b612d195f00f5422b245c0c51949bcb915` | 19/19, [lock](https://github.com/atto-lang/atto-source.java/blob/dd326112452ef7acb49673da4459d4f36325aa14/vendor/atto-stdlib/lock.json) |
| LLVM native | `4baa6d21ef9f7b4ce637496edc5eb3367f10fa58` | `8ac7822f0d33560707f3f36244537e014cbb3da8` | 27/27, [lock](https://github.com/atto-lang/atto-source.llvm/blob/4baa6d21ef9f7b4ce637496edc5eb3367f10fa58/vendor/atto-stdlib/lock.json) |
| Rust-generated Wasm | `7cd829fa3126b86fb09cca7a5f5434a37130f79f` | `5d4398f7b40879e06f5475f6c5b83e4cc7f7a2f3` | 18/18, [lock](https://github.com/atto-lang/atto-source.rs/blob/7cd829fa3126b86fb09cca7a5f5434a37130f79f/vendor/atto-stdlib/lock.json) |

LLVM keeps local `core/option`, `core/result` and `alloc/arena` source
because its native pattern lowering rejects the nominal patterns in the shared
versions. Java selects local path variants that retain existing behavior for
empty operands. The path guests exercise both target selectors. They ran on
macOS arm64. The alignment guest exercises valid and overflowing signed-64-bit
requests and nonpositive alignment in all three compilers.

The JVM run used the repository's CLI guest runner because Maven test
compilation on the pilot base fails in `ToolManifestV1Test`. This record
tracks local guest runs on the listed branches. Integration and hosted CI
status belong to the associated pull requests.
