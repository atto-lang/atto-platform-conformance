# Shared standard library rollout evidence

The local runs below used a macOS arm64 host. The JVM cases executed through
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
[shared catalog](https://github.com/atto-lang/atto-common-source/pull/330),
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

After switching to the canonical committed-source audit, the expanded compiler
heads passed the following focused runs.

| Target | Compiler commit | Compiler tree | Local run |
| --- | --- | --- | --- |
| JVM | `9796f00eba5ccd06c1483b746993166e1776557f` | `840c2da4d973269b15be8334df1f4213c6df4be7` | 3 packaged CLI guests returned 42 |
| LLVM native | `dc91b37f37e1485f567f763773aa78d925afd0b4` | `f63137e881fd95fc64dbefee9f3134765182c4a5` | 27/27 guest or rejection cases |
| Rust-generated Wasm | `eed7b830c7d9a022369bd6cf60f0c12e0fe7844a` | `84609fd201b2039afea9c236bbe5496f6ee7a1b8` | 18/18 guest or rejection cases with Rust 1.85.1 |

## LLVM-emitted Wasm comparison

The expansion LLVM compiler emitted `wasm32-unknown-unknown` IR from the
shared `core_cmp.atto` guest with `--library-profile=core`. LLVM Clang
20.1.8 linked it with `-nostdlib`. The isolated runner in
[atto-runtime.wasm at 7b25960](https://github.com/atto-lang/atto-runtime.wasm/tree/7b25960fd2897a94eb45933df5b3459c66478498)
observed result 42, zero imports, and zero host capabilities.

| Input or output | SHA-256 |
| --- | --- |
| LLVM compiler executable | `ac5947f384b7d4265a2cd2fb2da15eaab111ddd2e08f361db0653f9e7ddecaa4` |
| Comparison guest source | `b384433868ebf6502fa37385bd09fc7d654ee8b542226ac6ef86ddc4b3da9fdd` |
| Emitted Wasm | `2623df7cd761b681e23803ee27ec60b8ab1e50a9941ed6482bbbc16b581f7fea` |

The ordinary `atto-runtime.wasm` publication bridge rejects the comparison
fixture with `source imports require verified complete Wasm module graph`.
The execution above covers the LLVM backend's Wasm target and isolated
runner. Built-in import provenance through the publication bridge is pending.

## JavaScript and browser compiler

The JavaScript compiler's `--core-linked` path used the pinned comparison
source and emitted ESM that returned 42 in Node. On
`115db80f9fb4e9fb31befa3ca94e4a6f830f06bf` (tree
`6753fb6b1abf39d1305e78c7735bc2b24c171245`), 35 focused tests passed,
including alias resolution and rejection of caller-supplied comparison
source. See [JavaScript #1048](https://github.com/atto-lang/atto-source.js/pull/1048).

The [hosted comparison job](https://github.com/atto-lang/atto-source.js/actions/runs/48992322397/job/150689486503)
ran the static-link suite at `4228eba03097351b0685efb760dac4eb16275b42`
and tree `f5d44c3a9ff950891a4952d0b7a7f1f34d9bae10`.

The browser compiler built from Rust commit
`7cd829fa3126b86fb09cca7a5f5434a37130f79f` (tree
`5d4398f7b40879e06f5475f6c5b83e4cc7f7a2f3`) returned 42 on the same
fixture with zero imports. The test also checked reserved path and shadow
handling and observed that hosted output required a host binding. The
compiler binary hash was
`c07d5e6d67b3819bb40cd9cfb333d4c52cc4151a75c6955cf23cc228ef22b508`;
the guest hash was
`cbb28f0c6226cc9e6952da68939437f1c667ce026eaa26a7512f64d667c6171e`.
This ran the browser compiler's Wasm ABI under Node. See
[Wasm #938](https://github.com/atto-lang/atto-runtime.wasm/pull/938).

The [GitHub Actions browser ABI job](https://github.com/atto-lang/atto-runtime.wasm/actions/runs/48990697384/job/150684305924)
executed the same test at Wasm commit `0d155d4ce8d19b5500f848812ef85b534b30cbb3`
and tree `de4fe1eaaee7a9a1a35dd084e9f59c8e6d9f5d8e`. It verified the Rust
compiler tree and source lock, rebuilt with Rust 1.85.1, and returned 42 with zero
imports under Node 22. The compiler and guest hashes matched the local run.
The [rerun after the audit workflow change](https://github.com/atto-lang/atto-runtime.wasm/actions/runs/48991907941/job/150688177855)
returned the same result and hashes at `2d770dd9ec12d2600b2a54e7c20a3d09ee0be4e4`
and tree `71efe3d779cb93e2599d32945fa28fbc77d9f320`.

## .NET hosted source wrapper

The .NET compiler preserves the `stream_watermarks` named import by enclosing
the shared file-scope functions in that module. Its unchanged layered guest
calls the compiled functions through the ordinary CIL registry. At
`ffadb57ac1a9018531190f2b70dac8861dc37bc8` and tree
`cd969ebcd9f14bb4195f55ec9e7672d6442c6acd`, 129 self-tests passed, including
four executed library guests and seven expected rejections. Seven existing
unsupported cases remained explicit.

| Source | SHA-256 |
| --- | --- |
| Upstream `stream_watermarks.atto` | `8814fd504c414006570ae06b4059b777c84ef02882f6175978bb472a2bf1e6f6` |
| Embedded named module | `e68572c4e9af518416894bcdae6cad20bed7f9d464793f84be795e8901f60eae` |

See the [.NET draft](https://github.com/atto-lang/atto-source.net/pull/993)
and the [committed-source audit and wrapper draft](https://github.com/atto-lang/atto-common-source/pull/332).

## Shared policy expansion

These local receipts use an upstream source pin reachable from common-source
main at `d01f0d18c96e534d2b1bc6c58adc48f1b057f7a8` and tree
`9138cfa41b360b03dcc69fb6fd796c8c8daae239`.

| Compiler draft | Commit | Tree | Execution |
| --- | --- | --- | --- |
| [Java #3599](https://github.com/atto-lang/atto-source.java/pull/3599) | `4e122f35965a8daca44492196d6ef81c663adf31` | `a7a453669134d81643aad8ca970be726b52726dd` | Packaged byte matches for allocator stats and logical scrub policy, four JVM guests returned 42, and three rejection controls passed. |
| [LLVM #2167](https://github.com/atto-lang/atto-source.llvm/pull/2167) | `a967bfa13478c73a014d0576372e30c30466afed` | `ed5231b199e21a477161a175e561a056b3eff8d1` | 29 native library guest or rejection cases. The new guest imported byte budget, arena lifecycle and hosted watermarks. |
| [Rust #1926](https://github.com/atto-lang/atto-source.rs/pull/1926) | `cdf047e7885182fe79142801fc9e53d79cc3ef30` | `4cbc097b9b177c9b03f7d0b8fb8a71bd1ee0601f` | 19 library guest or rejection cases. A separate scalar arena program exercised 56 assertions and 352 differential cases. |
| [.NET #1044](https://github.com/atto-lang/atto-source.net/pull/1044) | `88d203375d2c83127c52ca75362b293f479ee50b` | `6777330890b3e9385b5fd947f86af691b56170f9` | 131 local tests including the compiled CIL byte-budget guest. |

LLVM and .NET import the same byte-budget declarations with a generated named
module. Rust imports the shared atomic ordering validation functions. Its arena
program compiles the shared file-scope policy directly. None of these scalar
guests exercises physical arena retirement or atomic storage.

## Shared borrow, file-text and allocation policies

| Source adoption | Compiler commit | Compiler tree | Local execution |
| --- | --- | --- | --- |
| [LLVM #2476](https://github.com/atto-lang/atto-source.llvm/pull/2476) | `30a5753a33629936b5fdba11da7afeab850f6ed3` | `f1d6df73e2598b748cfa28b6ec71350c549a3230` | 32/32 native library cases, including the registered borrow-range and file-text modules and rejection of the hosted unit from core. |
| [Rust #1926](https://github.com/atto-lang/atto-source.rs/pull/1926) | `b8f4f300223e825249196bde0637ec39e6a504e3` | `4b6420842d688f293f55d4c470123c94c203a9be` | 19/19 library cases. The arena program passed 56 assertions and 352 differential cases. |
| [.NET #1247](https://github.com/atto-lang/atto-source.net/pull/1247) | `5fc4be4a961fcc9ec503e7c757e13aa58d21dc61` | `f321162d32341b65551571970efdb43ea027c4e1` | 134 self-tests. The file-text guest executed through CIL and checked the embedded source digest. |

LLVM and .NET embedded the same file-text module bytes with SHA-256
`39dbd1caaec38c72c0a6e32f163d4ae22d38b1372f072c962af512551aacfc8d`.

The allocation capacity guest in [common-source #475](https://github.com/atto-lang/atto-common-source/pull/475)
compiled through the LLVM executable listed above and returned 42 natively.
It used upstream candidate commit `104b580442db89057decba2babd44f47e8c8c6ea`
and tested both backend capacity floors and the signed limit. Its local source
import exercised the proposed arithmetic before compiler registry adoption.

## December 30 ownership and guest receipts

The committed-source audit was rerun against trusted common-source main
`0f556354c4c2996f3cce4e1f27f0e929a7e9665f`. The following public default-branch
snapshots report the shared fraction of tracked production .atto bytes.
They establish source ownership. Registry admission and guest execution require
their own evidence.

| Public backend | Compiler commit | Compiler tree | Core | Alloc | Std | Total |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Java | `d3bcde292a6ad4c529087f8cb273295a9a36ab96` | `32ce6e27aa4504778d3aa2d96008ad895f05c87c` | 28.47% | 13.40% | 35.59% | 29.08% |
| LLVM | `c5d2b58fabc9e56ff06341c7452a06bda2ee4d29` | `26de5e6426618280d97b967400b9a1c7e433ed6b` | AUDIT_FAILED | AUDIT_FAILED | AUDIT_FAILED | AUDIT_FAILED |
| Rust | `b52252d2f1ae3f92362e2cffb4b87f4389afd2a1` | `a820ed6eb672fd1d0b20cf5754ca2642d344e9d2` | 53.29% | 56.47% | 64.55% | 61.04% |
| .NET | `d38bf6d7c4432c5293896238db516cd14e9ecf31` | `9929bcd0a9c51f9cfdd2642dfd5952817f142c76` | 48.93% | 39.07% | 66.69% | 61.41% |
| Cranelift | `9d01474245c193fbd65e3daf6beb9c483a94547f` | `65c89fc0fddb1ba39e625d0fc752d65d5f90095c` | 52.78% | 58.73% | 72.29% | 66.55% |
| JavaScript | `5f5e9c08545375d9c7e1fedb17a9648b777b7482` | `78abfc0083a3b7d75f4fae5de793dbb72b0a7893` | 52.14% | 43.35% | 73.77% | 65.01% |
| Forge | `f53e12f53658703f60b980fec051defa09003523` | `d1b98d75b0f01f31eb3a9fe132cde2374ec366ce` | 56.51% | 41.90% | 73.77% | 66.98% |
| HDL | `731784a10faa840d744fd63e236a97b183ff826e` | `3529d42c4ed5daac047eb880c746900fa23c18a5` | 52.83% | 0.00% | 5.41% | 17.76% |
| Wasm runtime | `96d88e4402fe0b920abcda2d98918bfa4321d150` | `b9202b45aab3c33fcda5020e13fbf73391a3db74` | 55.65% | 55.78% | 75.63% | 70.14% |
| Realtime | `74732291bcbc1f95fc9dfd66d72684f18396bedc` | `803de1b2e483ef5eaed4202ed1bd3cc34e3d9740` | 11.80% | 0.00% | 0.00% | 6.49% |
| Atto | `cd534f295fbb903783a6ed5f075442d612bcde85` | `7614719597c5ca3cd6fb553778207205eff89ac2` | 34.73% | 37.13% | 30.74% | 33.85% |

HDL's freestanding profile applies the sharing floor to core. The alloc and
std columns report repository inventory only. The LLVM audit rejected a
tracked numeric module whose imperative syntax changed without a matching
lock update. Its exact ownership ratio is unavailable at that commit.

| Draft | Exact commit and tree | Local execution and ownership |
| --- | --- | --- |
| [Rust #1926](https://github.com/atto-lang/atto-source.rs/pull/1926) | `a72fe2049cf98d5419637104859b2adef4aa8ce6` / `7f7873e6c1335ca4865c9870df53016860aa4761` | 19/19 compiled library cases, 56 arena assertions, 352 differential Wasm cases, wrong-oracle rejection. 43 pins; core 56.56%, alloc 60.83%, std 64.55%. |
| [.NET #1247](https://github.com/atto-lang/atto-source.net/pull/1247) | `9afa6c4029efe958d60e1f25273d38d138ace2d4` / `3915f323444eb03701eeda63b5589bdf46e297aa` | 141/141 managed suite entries, 10 executed library guests, seven denials, seven explicit unsupported. 42 pins; core 54.78%, alloc 39.07%, std 66.97%. |
| [LLVM #2620](https://github.com/atto-lang/atto-source.llvm/pull/2620) | `3f4d09edfa263b8ceb335fd3ac03c42319cc352c` / `d796996aabe9dd3d371879a9b0ca767647bcf449` | 32/32 native library cases; 64 borrow model vectors and seven mutations. Restored valid audit with 56 profiled units, of which 52 are shared files; core 38.54%, alloc 18.86%, std 70.49%. |
| [Common #475](https://github.com/atto-lang/atto-common-source/pull/475) | `3377f476b7b41bb252b0b924bd9d44e5e68bdd32` / `eacd46d760acc981225366ea23f37d64bf9b2073` | 16 profile and 42 source/layer tests; native LLVM fixture returned 42 across all 16 cases, including floors 4, 8 and 16. Candidate source compiled by relative import. |

The Rust and .NET drafts both pin common-source commit
`f3a44e2ab4daa7e8f6672fc6da6d069c56bbf5cb` with tree
`3cbd6c08cbda5941b99cfe6c63fec9f775b68378`. Rust used toolchain 1.85.1
and compiler SHA-256 `cd3b2d894b729128a29216c8813bcb6691d68a37e9af8db72d86328c51f061e9`.
The .NET suite used SDK 10.0.405. Four .NET borrow-range
guests exercise 64 contract vectors and four signed-i64 bounds through the
ordinary registered module. Each verifies the embedded SHA-256
`b3d763362d91f304ab37bca7de2957741bb1c644fcc358129e3517afe15688f8`,
which matches the LLVM wrapper. Scalar range and capacity calculations
leave ownership and allocation enforcement to the compiler and runtime.
The LLVM draft retains a declared local numeric variant. An attempted
full pin refresh rejected general nonliteral scalar update arrows in
the native frontend. Explicit source revisions and variant hashes maintain
the ownership audit while that compiler capability is expanded.

The prospective capacity-growth module and a .NET floor-16 delegation
wrapper also compiled through the .NET source module compiler on the same
head as the .NET draft. Both CIL guests returned 42 and witnessed capacity
source SHA-256
`93810d2d85783622093b87edfb0bdc75079cfbfb1b17ab18a48acd509b7f5609`.
The production allocator wrappers depend on a landed common-source pin.

### Hosted public common-source recovery

[Origin run 52682014373](https://github.com/atto-lang/atto-common-source/actions/runs/52682014373)
completed with zero allocated jobs. After a successful
[source-free carrier probe](https://github.com/networking-components-test/atto-ci/actions/runs/52683947929),
the public common-source Git tree was copied through connector Git objects
and every one of 2,607 blob paths, modes and hashes was independently compared.
The verified private carrier (repository ID `1459025812`) ran its own local
checkout of carrier commit `54ab3e72959b010a87c57bfb08cf5534c75e4a7b`,
carrier root tree `2f0fa9c4dfe206b668a2e752b28cfc64d1191ccb` and source subtree
`eacd46d760acc981225366ea23f37d64bf9b2073`.

[Hosted job 163047978836](https://github.com/networking-components-test/atto-ci/actions/runs/52685027031/job/163047978836)
ran eleven successful steps on runner `1000000550`. Its locally materialized
synthetic source commit `6c16170e98305e33c4f565a92e5e773ab6c9b310` had the
original exact root tree. It passed 42 source/layer tests, 4 endian tests,
16 backend-profile tests, 38 immutable-pin/tool tests, Clippy and formatting,
five profile emissions, two UTF-8 arithmetic SMT checks and one native C++
allocator host test. The carrier job qualifies those commands on the exact
source tree. Origin required checks are outstanding and compiler draft hosted
checks remain unexecuted.

## Canonical syntax refresh and portable arena padding

The LLVM, .NET, Rust and Java drafts now pin the same trusted common-source
revision, `0f556354c4c2996f3cce4e1f27f0e929a7e9665f` (tree
`2c553c8bd07df8d99a2239ef6ae366da03a3c16a`). This refresh preserves their
compiler-owned import registries and independent scalar policy witnesses.

| Draft | Compiler commit / tree | Core | Alloc | Std | Local execution |
| --- | --- | ---: | ---: | ---: | --- |
| [LLVM #2620](https://github.com/atto-lang/atto-source.llvm/pull/2620) | `cbfbf60a44652cf4fafbafa49969e7a52ffd4f2f` / `4e41003002623936280ce4f8c063840d74cb12a6` | 41.84% | 18.93% | 70.46% | 32/32 native library cases; 26 intrinsic scalar arrow guest executions and 11 diagnostic denials; 2 hosted-policy native guests (56 canonical vectors). |
| [.NET #1247](https://github.com/atto-lang/atto-source.net/pull/1247) | `f50bdac016ab7213988a270221b3d8cdb62294ad` / `f3d53f7dc76e589475d5456c265e60d93862e389` | 54.60% | 39.16% | 66.95% | 141/141 suite entries, 11 executed library guests, seven denials, seven explicit unsupported; 56 arena assertions and 352 CIL differential cases. |
| [Rust #1926](https://github.com/atto-lang/atto-source.rs/pull/1926) | `87d8d0431deedfff966f5b35815642350f3c3511` / `31fe3aaf98841106d40667cce079dd87bd59523d` | 59.92% | 60.85% | 65.22% | 27/27 compiled Wasm library cases, including newly registered core, alloc and std policies; 56 arena assertions, 352 differential cases and wrong-oracle rejection. |
| [Java #4019](https://github.com/atto-lang/atto-source.java/pull/4019) | `33d6410b8d8d347fae2cf66f6c198ab76255455b` / `c6cf6eb4d93aa96e7f7df600c28db043a53b913c` | 31.10% | 15.06% | 35.54% | 28 launcher cases (21 positive and seven denials); 53/53 executed targeted JUnit tests; 56 arena assertions, 352 differential cases and wrong-oracle rejection. |

LLVM supports explicit checked intrinsic scalar update arrows in statement and
index-loop contexts, allowing canonical numeric source to replace the temporary
local variant. The remaining LLVM complete variants are Option, Result and
arena. The managed and Wasm arena registries now link both the core bounds and
alloc lifecycle policies. .NET and Rust also link the shared borrow-range and
file-text units through their normal compiler paths. All four ownership
audits pass. The local LLVM hosted-policy sanitizers ran with ASan leak
detection disabled for macOS; Linux workflow settings are unchanged.

Java now registers and packages eight additional units, with seven canonical
bodies and a retained owned-string formatting variant. The 43-unit profile
includes 39 shared files and four whole-file variants. Java core/mem keeps its
previous implementation because runtime ownership lowering rejects canonical
scalar arrows (`E_COPY_FORBIDDEN`). Alloc/text_fmt retains its previous owned
String update implementation because the type checker rejects the canonical
arrow (`E_COPY_GRAPH_UNPROVEN`). Both variants are excluded from shared-byte
credit. Relative to the Java base pin, the .atto-only ratios moved from
28.47% to 31.10% core, 13.40% to 15.06% alloc, 35.59% to 35.54% std, and
29.08% to 29.70% overall. Local JVM execution used the Truffle fallback
interpreter because the installed JVMCI/Polyglot versions differed; optimized
JIT and Native Image execution remain outstanding. Java origin [CI run
52690163356](https://github.com/atto-lang/atto-source.java/actions/runs/52690163356)
completed with zero jobs scheduled.

The shared core arena padding candidate in
[common-source #572](https://github.com/atto-lang/atto-common-source/pull/572)
has commit `199d97fcbd094238657177f395fea71e49497b07` and tree
`163a017004a0a117d62579f0c8bce808e5410a09`. It computes the remainder using
the power-of-two alignment mask after the existing bounds checks. Rust's
checked division proof cannot establish a nonzero divisor from the alignment
helper, so its local variant uses the candidate body with SHA-256
`27586381eb9a0c3a36dd71ebb6157e3c52728804cd2d04702e5136ea00965b45`.
That variant is excluded from shared-byte credit until the candidate lands.
The same candidate wrapped in a module has SHA-256
`c472fde2c33e6abcd43d62709e1825bb1a1bb22ff13a2669413cf28b3252df5c`.
Its compatible 13-case arena fixture returned 42 through local LLVM native
execution, .NET CIL and the Java launcher using the exact wrapped candidate
through a relative import; the Rust registry guest and 352-case differential
exercise the exact candidate body. The shared host reference
checks all 63 positive power-of-two alignments against widened signed
arithmetic. These results do not confer physical allocator authority.

Common #572 also passed the authorized private alternate hosted
[byte-contract job 163060464037](https://github.com/networking-components-test/atto-ci/actions/runs/52688846223/job/163060464037)
with all 11 steps successful. Its origin
[run 52688444358](https://github.com/atto-lang/atto-common-source/actions/runs/52688444358)
failed before a job ran because of the source organization Actions budget.
The carrier subtree matched the candidate tree across all 2,614 tracked
paths, modes and blob SHAs. Carrier commit
`63ccae4df2c844b00a36d03fbe406641e3f5fd77`, tree
`922396572c33d76e6079758e36c01b9628c8aff6`; runner-local synthetic commit
`a96d36dabb8041fff057b1099bb964deebeb6fce` reproduced the exact source tree.
Executed commands covered 42 canonical tests, the alignment oracle, 16 backend
profile tests, immutable locks, SMT and the shared allocator host test.
Origin required checks and independent reviews remain outstanding.

## January 2 source ownership and rollout

The source audit inspected 23 public `atto-source.*` repositories and the
renamed `atto-runtime.wasm` repository using locally fetched main Git refs.
Refs advanced during the audit, so each row identifies its exact commit and
root tree. The tool verifies pinned bytes against trusted common-source main.
The percentages measure `.atto` library bytes, excluding fixtures and
experimental sources under the tool's normal inventory. The total includes
actor-tier bytes where applicable. `n/a` means there are no in-scope source
bytes for that layer; it provides no compiler or library maturity evidence.

| Repository / exact audited commit | Git tree | Core | Alloc | Std | Total | Shared files / files |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [atto-source.atto](https://github.com/atto-lang/atto-source.atto/tree/32d17411d139c00f933bc6ba97ef683342d21fde) | `d8ccb4f83ad54260871fddb538b8cfd4fe054f07` | 34.73% | 37.04% | 30.74% | 33.83% | 6/15 |
| [atto-source.c](https://github.com/atto-lang/atto-source.c/tree/851ac1ea55ff9f86a74e97227e65453d487b5124) | `acb35d7a44ec29697c37d10fa41439f4ee1ca759` | n/a | n/a | n/a | n/a | 0/0 |
| [atto-source.compcert](https://github.com/atto-lang/atto-source.compcert/tree/54ec46d988c35ae4d177633400f222c4b3e228a2) | `f4f0494974aac67daab1cc57c9872e2c77201953` | n/a | n/a | n/a | n/a | 0/0 |
| [atto-source.cranelift](https://github.com/atto-lang/atto-source.cranelift/tree/1264e5358293ef9dbff6f3ebd8f4b11aec48162b) | `16d73b677faf737bba0a5f0897c2bc6aa1810a91` | 97.76% | 100.00% | 97.97% | 98.48% | 168/172 |
| [atto-source.forge](https://github.com/atto-lang/atto-source.forge/tree/82af7780d9d0f07192791f6766206680f3bcb7e7) | `ecdaf6e8cbf106b853671cfa16a38e4278efd844` | 90.28% | 87.07% | 97.81% | 94.43% | 51/56 |
| [atto-source.gcc](https://github.com/atto-lang/atto-source.gcc/tree/f13a337a98e9aa85e36e4656165d080934e460e7) | `4a7b34d1ea4a37563738c61080d14f6b9b37c74c` | n/a | n/a | n/a | n/a | 0/0 |
| [atto-source.graal](https://github.com/atto-lang/atto-source.graal/tree/94e9f9732cb5ae632aec5d84da0b51c22d66d1bd) | `92d90e633851af7b99fc942be0e5f816d81b2521` | 91.33% | 96.72% | 74.84% | 84.08% | 171/207 |
| [atto-source.haskell](https://github.com/atto-lang/atto-source.haskell/tree/51cd156c0ef25b1e70d8ecc8ba0de8646c955a2e) | `cda0f27f1cedf23fe8b2ba528815cadea6e9012a` | n/a | n/a | n/a | n/a | 0/0 |
| [atto-source.hdl](https://github.com/atto-lang/atto-source.hdl/tree/afa68027e218904c98b43916df737c66088c7bcd) | `635dfb36bc2fc0989efc1e97afa687dbe6068028` | 95.51% | 82.41% | 91.93% | 91.37% | 36/44 |
| [atto-source.java](https://github.com/atto-lang/atto-source.java/tree/ed57db2876a438667d77ee6ae9577c836e90d4b4) | `82aca96b86772906753e67a543972659096eb5a7` | 91.33% | 96.72% | 74.84% | 84.08% | 171/207 |
| [atto-source.js](https://github.com/atto-lang/atto-source.js/tree/40d20d7bbf3a8489a1baacf8d4a4edfdd133500c) | `84855652f6c7e4a8738773e3b852a61f68d1e34c` | 86.35% | 84.88% | 98.89% | 93.58% | 42/51 |
| [atto-source.lean](https://github.com/atto-lang/atto-source.lean/tree/980b4fe5c1af55d9200e80bb1762776557ff6c27) | `2bda150a019837ab3f9c962b86ec4d7efbab7b80` | n/a | n/a | n/a | n/a | 0/0 |
| [atto-source.llvm](https://github.com/atto-lang/atto-source.llvm/tree/67815df856684c231b1b5786e81ac848c24bfb9d) | `50cdc910118374df03ad8bae8538e522716e8133` | 87.83% | 94.99% | 91.86% | 91.85% | 164/184 |
| [atto-source.mini](https://github.com/atto-lang/atto-source.mini/tree/c630c9a7be066fefe75e6249f639945abdcaa650) | `47585c83c08f685eda064bc12fafd4c912079067` | 100.00% | n/a | n/a | 100.00% | 1/1 |
| [atto-source.mlir](https://github.com/atto-lang/atto-source.mlir/tree/21a30c00a10f92e5d45b7c95e3c73c58d1d37194) | `c61ce38f966df67c48bb0c93dd4b8440d440efb2` | n/a | n/a | n/a | n/a | 0/0 |
| [atto-source.net](https://github.com/atto-lang/atto-source.net/tree/f545b8f5ea55c56fd1ca6beb86aa36cc9851e6a3) | `d35339bca20a63e9ce6b4278411f0b96b7963c00` | 95.72% | 98.36% | 91.54% | 94.85% | 174/190 |
| [atto-source.ocaml](https://github.com/atto-lang/atto-source.ocaml/tree/b4b367d27d4089baf53b5afeaa216bf7ce6d113d) | `4b9c7c52275fe0b88c800d8df702d52bf09b19e0` | n/a | n/a | n/a | n/a | 0/0 |
| [atto-source.qbe](https://github.com/atto-lang/atto-source.qbe/tree/9c2bf970b32148bdd589ca9a8752e71d76f6dfca) | `79c161c515b543245be51a6f319135026340913a` | n/a | n/a | n/a | n/a | 0/0 |
| [atto-source.realtime](https://github.com/atto-lang/atto-source.realtime/tree/74732291bcbc1f95fc9dfd66d72684f18396bedc) | `803de1b2e483ef5eaed4202ed1bd3cc34e3d9740` | 11.80% | 0.00% | 0.00% | 6.49% | 2/13 |
| [atto-source.rs](https://github.com/atto-lang/atto-source.rs/tree/1f501f7fae55674a876f9c17f2cf7206a977dfc1) | `e73b519dbc13bb6a96834fd550e3cd62d4cacaac` | 96.95% | 97.89% | 92.28% | 95.47% | 174/183 |
| [atto-source.rust](https://github.com/atto-lang/atto-source.rust/tree/7fcef9653e1cd6d27e6ea91b0a9c1c9d884e2a5f) | `fd86ce1fbc07f9e5fe2bd7ed9b2facd5d52ea7d2` | n/a | n/a | n/a | n/a | 0/0 |
| [atto-runtime.wasm](https://github.com/atto-lang/atto-runtime.wasm/tree/a897fa76c477d9a0c8ea0f52096ff14cc0a624e3) | `964f2cad4a50910b0c8a170c99bbea41fa9bd416` | 88.59% | 100.00% | 98.27% | 96.36% | 57/61 |
| [atto-source.wasmtime](https://github.com/atto-lang/atto-source.wasmtime/tree/43d92945405f8462fc973fd3b42e5f1a44bfda10) | `53c0f7106e24581452afb0c1734c88f6162b9850` | n/a | n/a | n/a | n/a | 0/0 |
| [atto-source.zig](https://github.com/atto-lang/atto-source.zig/tree/d57aa75bac6584e661b68c3dde1c412a2bfff687) | `43cb6f4f91f721e7e0318eda8e57a3f0cb1aeaf3` | n/a | n/a | n/a | n/a | 0/0 |

### Admission prerequisites for the remaining backends

The exact main commits in the inventory also identify eight compiler scaffolds
whose `atto-capabilities.json` declares `source_state: scaffold`,
`source_compilation: not_executed`, `guest_execution: not_executed` and
`certification: NOT_CERTIFIED`: CompCert, GCC, Haskell, Lean, MLIR, OCaml,
QBE and Zig. The default drivers are documented as fail-closed compilation
stubs. GCC, MLIR, QBE and Zig also document an explicit hosted archive-session
preview using the LLVM source checker for that bounded profile. That preview
supplies no general library-import qualification. Wasmtime is an execution
host whose README assigns source compilation to `atto-source.rs`.

For each scaffold, the first shared library adoption should accompany a
supported source-compilation or typed linked-IR path. The source importer
should pin a trusted common commit and tree, qualify a small dependency-closed
core unit with a real guest and an unsupported-import denial, then add alloc
policy and hosted std modules as those target capabilities become available.
An IR-consuming backend can use the existing frontend's resolved, checked
library inputs and record both frontend and backend identities. An execution
host should qualify that frontend's compiled guest artifacts, together with
its own host ABI and capability profile. These are admission prerequisites;
the inventory above remains a committed-byte audit of the actual checked refs.

Graal's repository instructions assign shared parser, checker and standard
library changes to Java first, followed by integration into Graal. The Java
hosted database-pool and logging draft is therefore the upstream integration
point. Graal's independent pin update and target-specific execution evidence
are tracked on their own heads.

The older common arena candidate [#572](https://github.com/atto-lang/atto-common-source/pull/572)
is merged, as are the earlier LLVM, Rust, .NET and conformance receipts.
The newer shared registry work makes several previous draft percentages
historical. The following integration heads were qualified against their actual
new bases and retain the production source pins.

| Integration | Head / tree | Core | Alloc | Std | Verification |
| --- | --- | ---: | ---: | ---: | --- |
| [Atto bootstrap #95 (merged)](https://github.com/atto-lang/atto-source.atto/pull/95) | `9aa262a0c1832b0f7d260b7344047bba764ae083` / `ab05d5d5488e5ce5d35d440601b2c8c24230bc65` | 84.99% | 100% | 76.18% | 14 exact-head origin checks passed. The merge commit retained the exact tree; the historical Stage-0 and projected-driver evidence is recorded below. |
| [Atto bootstrap #101 (merged)](https://github.com/atto-lang/atto-source.atto/pull/101) | `d4b7475482dea38a8b2b9c158ef63e84ab7888eb` / `2d5472a05030c15354e66f9609a0e900f3017df7` | 90.99% | 100% | 85.84% | Subsequent source adoption of byte_region, io and buffer. Exact main tree audit passed; the PR reports 211 driver programs, 368 general, 68 storage and eight profile denials in private verification. Origin jobs queued at this checkpoint. |
| [Java #4019](https://github.com/atto-lang/atto-source.java/pull/4019) | `0ddd7a5503d4e9ea0c528b65a22bee44b1b9a594` / `1708dc0b30c2454ea61c4db218d8652b6f596f41` | 91.33% | 96.72% | 78.10% | 26 focused JUnit tests, six executed database-pool import selectors, canonical policy and ring-buffer guests, legacy log smoke, and 19 source tests. Earlier replay qualification is recorded below. |
| [JavaScript #1486](https://github.com/atto-lang/atto-source.js/pull/1486) | `767ee71b433be7deda99bbb5ea6a27b28d175069` / `f4efdff1da914bfb486410a0c78f793fc1c6a3ba` | 89.99% | 84.80% | 98.89% | Seven exact common fixtures returned 42. All 55 selected tests passed, with 180,306 CLI-linked guest numeric checks across the seven added modules. Previous-head full suite evidence below. |
| [.NET #1578](https://github.com/atto-lang/atto-source.net/pull/1578) | `ced5d0d0af869dc7904b7ac3b77d8826ca95ca7b` / `9ec59c054cbf766f64f257426f9b1be7e6ae0cb2` | 96.01% | 98.64% | 95.55% | Managed and macOS ARM64 NativeAOT execution of the 65-case relative fixture and exact pinned common path fixture, 134 source vectors, nine structured import denials. |
| [.NET #1583](https://github.com/atto-lang/atto-source.net/pull/1583) | `e91ab9dbad0a0bbfe1427234e5537a6dcebd2bbb` / `63f061d09a3676a33d08c088f20ecc53d275af4b` | 97.06% | 98.64% | 91.75% | 24 scalar guest checks and 5,929 signed bounds invocations via managed CLR, 38 generic compatibility checks via managed and NativeAOT, typed moved-value denial. |
| [Rust #2613](https://github.com/atto-lang/atto-source.rs/pull/2613) | `ecf75df90b3e37ad4e0816254b1989344d5b5187` / `150a011a8ad4ac0a16cf2d11e482af56778f4128` | 97.71% | 97.89% | 92.28% | 175-unit profile, 36 library cases, seven source tests; 56 arena checks, 352 differential cases and wrong-oracle rejection. |
| [Realtime #74](https://github.com/atto-lang/atto-source.realtime/pull/74) | `68877bd80da01be287799bc043b73586b6881f23` / `f406a638d03b44fef841fce99c82fe6777a70b04` | 73.00% | 0.00% | 75.46% | 18 source tests, six host-oracle tests and 11 actual closed-kernel tests. Imported library execution on this target is unqualified. |

All eight integration committed-tree source audits and baseline comparisons passed. Origin
Actions started running material jobs again. The Atto bootstrap source-ownership
[job 164821773364](https://github.com/atto-lang/atto-source.atto/actions/runs/53224195607/job/164821773364)
passed on prior head `8dcc75db4db108ac206666610cff811a931caf6e`. Its
[native driver job](https://github.com/atto-lang/atto-source.atto/actions/runs/53224195274/job/164821772029)
failed linking current LLVM console ABI symbols; the newer head adds those
symbols through the existing bounded output adapter. Local source and Stage-0
rechecks passed and the C ABI harness passed under UBSan. The exact prior head `a4ee1afa22c7b7789610dc576b0329d2066be038` passed [native job 164830357261](https://github.com/atto-lang/atto-source.atto/actions/runs/53226841183/job/164830357261) and [source-ownership job 164830357760](https://github.com/atto-lang/atto-source.atto/actions/runs/53226841408/job/164830357760). Earlier head `4574af30c47af6e2578ed33ab6b5b35331eb675f` pins math and hash, admits math/hash/cell through the embedded bootstrap registry, supports the canonical `; do` statement delimiter, and records the legacy perf-policy and hosted assert source variants. The exact-head audit establishes 85.63% total shared Atto bytes. The Stage-0 Rust compiler SHA-256 `efb0fe3329ca1fdbf9eea6ef91825675cb2c6bba830360f1011f71c844f92eab` executed the staged cases. The host projection's emitted imported guest linked with Clang. The available older local LLVM compiler rejected an existing emitter syntax at that checkpoint. Realtime [source-ownership job 164827519511](https://github.com/atto-lang/atto-source.realtime/actions/runs/53225960909/job/164827519511)
passed all seven steps at the listed exact head, independently reproducing
the byte ratios. The Atto bootstrap retains the legacy actor probe IDs as a local extension. Realtime
has three full variants for explicit-clock performance, guarded single-division sizing and
its existing sampling/module contract. Realtime's common library candidates
were separately exercised by other compilers: Java passed the five portable
core units and std/test_assert, but rejected standalone std/assert with an
Error-subtype throw admission diagnostic. The older Rust compiler rejected
three combined-condition fixtures; the newly built Rust draft passed all five
core units. Its hosted assertion and test-result guests were rejected by
generic-constraint and constructor-arity admission respectively. These runs
establish cross-backend source evidence only.

The final Atto #95 head `9aa262a0c1832b0f7d260b7344047bba764ae083`
passed all 14 exact-head origin checks, including [native driver job
164873810998](https://github.com/atto-lang/atto-source.atto/actions/runs/53240315062/job/164873810998)
and [source ownership job 164873811880](https://github.com/atto-lang/atto-source.atto/actions/runs/53240315381/job/164873811880).
Its merge commit `ee0fc7ddc0b7beffa0ed47dfe056694c1743d6d3` retains the
exact root tree `ab05d5d5488e5ce5d35d440601b2c8c24230bc65`. The independently
repeated source audit and previous-head comparison passed against common pin
`c31395cfe91cda86377dc25465ecd7ca7f06914a`, tree
`dc9c90c0ce3e0085d4ee2ebe80a5b671a901926a`. The later merged #101 main tree
adds three canonical source units at the same pin, raising total shared bytes
to 91.44% (28,749 of 31,439). The main-tree source audit and comparison against
#95's merge commit passed. The #101 PR body reports tree-identical private
carrier verification [run 53244654356](https://github.com/drone-mngr/atto-ci/actions/runs/53244654356),
with native LLVM 18 execution, source/profile denials, IR replay cases,
JVM scalar parity and byte-identical frontend emissions. The carrier job
steps could not be independently fetched because the GitHub REST API rate
limit was exceeded. Origin checks for that later head were queued.

The Java replay adoption at prior head
`14aab2264059d78f32cb0aa95937101e34b378bc` pins canonical `alloc/replay_stream` at
`879c6b45309a144a115f7e81b001749b5c51248e`, with one local forwarding
`window` export that preserves the existing relative-path API. Every prior
pinned unit's bytes remain unchanged. The assembled replay source SHA-256 is
`1ffce2c3801376630d5d80c82c3d2651f88750bc9bc43e3df309a8baad372ecc`.
The exact committed source audit reports 84.92% total Atto bytes. The
unchanged guest fixture executed 80 ordered checks through the relative path
and another 80 through `atto.alloc/replay_stream`, using canonical
`new_window`. Compile-only executions produced no guest receipts. The
four registry/package JUnit tests passed; the 14 exact-head model/reference
jobs passed using local Z3 5.4.2 and JDK25 ARM64 for the JVM reference lane.
All proof model and mutation-oracle hashes and expected outputs were retained.
The exact-head deterministic failure witness reproduced the expected `generation`
assertion failure twice on the JVM launcher after both positive guest runs,
with matching witness digest
`a5325014190cab0a761306476870a0d816606d255e50cae3141e2ec00bdd50ce` and
receipt payload SHA-256
`d6b89639a6ad2479519b92439e502100e073529f43cf9fb4e8040f0d0042fc84`.
The origin JDK21 x64 gate is separate. Earlier exact head
`a66b4ce5ac926765f8f88e36e6f9716b9756d485` supplied the 35 library harness
cases, 42 executed targeted JUnit tests, ten launcher guests and arena
differential receipts in the preceding comparison.

The latest Java head retains the same common pin and packages the canonical
`library/alloc/db_pool.atto` under the existing `@std/db_pool.ores` resource
identity as well as `@atto.alloc/db_pool.atto`. The duplicate physical
`stdlib/db_pool.atto` has been removed. Both packaged resources have SHA-256
`e12f7a2df15673c7503b989ed1fdf201f79c0ca254609c9dcbac60d4dcd5fd43`.
The hosted `stdlib/log.atto` forwards five severity and budget policy
functions to `atto.std/log` and retains its existing `actor_id` record
and queue API. The canonical `atto.std/log_buffer` ring buffer retains
its `source_id` interface. The exact committed-tree audit reports 85.85%
total Atto bytes. The three canonical fixtures match the common pin byte
for byte. All 26 focused JUnit tests executed against the candidate classes
and resources, with six database-pool selector receipts and successful
canonical log-policy, 1,000-record ring-buffer and legacy log smoke guests.
All 19 JavaScript source-contract tests passed. The normal Maven lifecycle
subsequently completed compilation of its full test tree and executed all 26
selected tests with zero failures, errors or skips. The six database-pool and
two canonical logging guest receipts were reproduced on JDK 27 with the
interpreter-only Truffle runtime. Origin checks remain pending.

JavaScript #1486 first adopts `core/arena_plan`, `core/capacity_plan`,
`core/html_text_width_v1` and `core/u32_endian` at its existing common pin
`bfb40d8f4447bff8c635a0e767f08365ca557e4e`, tree
`db6e5c03489d60a934d08ea52f8d0df56562a6f2`. Both production and vendored
copies have identical bytes. Its static linker authenticates the bundled
sources by SHA-256 and admits one dependency-free unit through a qualified
module import. Flat sources are wrapped only during linkage. The initial linker-head
audit reports 46 pinned files and 93.79% shared total Atto bytes. The four
new CLI-linked guest APIs passed 17,474 capacity, 23,409 arena, 31,720 HTML
width and 3,066 byte-lane numeric checks under Node 24.21.0 on macOS. These
exercise actual compiled ESM functions with independent host-side oracles.
The later head `01801c83d97a3c3be5b491b5a9659349ff96ef7a` admits the
canonical scalar counted-loop syntax with scoped integer binders and
immutable bool locals. It runs all four exact canonical fixtures through
the production CLI, each returning 42, and passes an additional 9,000
counted-loop control-flow differential cases and cleanup/overflow checks.
All 29 selected tests passed. The earlier head
`b688d119b233fa21c6da5b7dbfde98f2ba8dc267`'s full local suite recorded
5,206 passes, eight skips and 39 failures in eight existing test files. The failures include
Linux-only storage, no-follow and GNU-stat checks, temporary-path
canonicalization and borrow-harness admission. The exact base
`7460ed6f003e7e2741f052304f22d2bd98fca399` reproduced all 39 failures
in the eight-file run (19 passed), with identical failing file, line and test
name sets. The full rerun at the counted-loop head passed 5,214 tests,
skipped eight, and reproduced the same 39 failure identities.

The subsequent size and alignment head
`6b19722091081601f3777e7fbbf3292eaa7e7ca8`, tree
`8d3195e1f9d66c691a981c816094f5429e9247cb`, pins `core/size_math`
(source SHA-256 `d180c7c46fa169a2954f49654730fcbfb62044a594e543e4ec33052391e606e5`)
and `core/aligned` (source SHA-256
`9b3dad9a2901079e897d0c875524baa99c42d50e6c4a2565eccdbe7e3bd4e67b`).
The scalar loop validator supports int and bool returns in ordinary module
functions, and the canonical named `Integer.div_trunc` resolves to the
checked signed-i64 quotient IR. Both exact common fixtures returned 42.
All 48 selected tests passed, including 28,878 size and 68,978 alignment
checks against independent BigInt oracles. The full suite recorded 5,220
passes, eight skips and 40 failures. The 39 previous baseline failures
reproduced, and the additional `machine-v1` shell frontend timeout
reproduced in isolated runs on both that head and the unchanged original
baseline. The test and implementation bytes for that timeout are identical.

The latest head `767ee71b433be7deda99bbb5ea6a27b28d175069` pins
`core/integer` (source SHA-256
`3b291a26d21851571e3a24ab124fc22c1a7795b8aa04201ceec35cf17a91e708`,
fixture SHA-256 `65f9ec878a588d3f4c3c9ce88f1833c91ef9435bb4559eebfb43235911233c92`).
Its exact fixture returns 42, with 6,781 additional imported-guest checks
covering signed rounding, GCD, LCM, integer roots, midpoint and tagged
Option results. The midpoint source uses sequential conditional writes;
the compiler uses the existing checked scalar-state IR for one iteration,
including tests of assignment order, lazy fault evaluation and immutable
binding rejection. All 55 selected tests passed. The exact committed-tree
audit and predecessor comparison verify 49 shared files and 94.05% total
shared Atto bytes. The exact latest-head full Node run recorded 5,223 passes,
eight skips and 41 failures. The 40 previously reproduced base failure identities
recurred; the additional native-buffer host timeout reproduced in independent
runs on the exact candidate and original base. All 41 failure identities match
the combined unchanged-base runs. Origin CI remains pending.

### .NET lexical path compatibility

[.NET #1578](https://github.com/atto-lang/atto-source.net/pull/1578)
head `ced5d0d0af869dc7904b7ac3b77d8826ca95ca7b`, tree
`9ec59c054cbf766f64f257426f9b1be7e6ae0cb2`, forwards the historical path
source to the already pinned `atto.alloc/path_lexical` unit from common
commit `126e079ff634f2f312c1483abc54b64e29d5da60` and tree
`8a6d8c7a1ec1ef27f8a647668a2a1e937ef8ff9f`. Its 20 direct functions,
two Windows conveniences, public two-argument Path constructor, factory
and 12 methods preserve the previous source API. The compatibility file
shrinks from 15,603 to 5,138 bytes. The committed-tree audit and baseline
comparison passed, verifying 182 shared files of 197 and increasing shared
Atto-only bytes from 95.29% to 96.73% (std from 91.75% to 95.55%).
The canonical source SHA-256 is
`361a31e041aeddf30ceeffb5407de465b5f5b8f0e8d1aa835bce0c4040e10e25`.

The .NET SDK 10.0.405 Release compiler emitted the exact 65-case
relative-import fixture with graph SHA-256
`e57b0d685fd278dd3d04868a7564bf276990f8cf072b4922be1777e9049dddb6`.
The resulting managed guest and native macOS ARM64 executable both exited
0. The native binary SHA-256 was
`51759dfe6f45401657e9c1f57c9b61718e926e49a0300279824ec873f886f7ff`.
The exact pinned common path fixture, with a compiler-owned import prefix,
also returned 42 in managed and NativeAOT execution. Its graph SHA-256 was
`883ce21c5015401acf30c87093caeef16d8de3a6475f2b5e59703c7b96f2d671`;
native SHA-256 was
`68df6a181b3e37524234618ef4fd3b50aa097215388f43ed3c7977c9f9a5d279`.
Both source checks passed with six mutation negatives each, including a
changed compatibility forwarding call. The actual structured compiler
import-denial self-test retained nine reserved rejections and the CIL
positive control; the nominal compiler also rejected `std/path`.
The 134-vector source model passed all 28 signatures. The full
standard-namespace 134-case guest and complete .NET test suite remain
unqualified. Origin checks were queued.

### .NET scalar and generic compatibility adapters

[.NET #1583](https://github.com/atto-lang/atto-source.net/pull/1583) head
`e91ab9dbad0a0bbfe1427234e5537a6dcebd2bbb`, tree
`63f061d09a3676a33d08c088f20ecc53d275af4b`, is an independent draft
against main `1018933913046507f8f77809deafa9da32eb66a2` and tree
`865e4f63e62b2b1677b08fb86a87710bd20ebfd0`. Its committed-tree audit
and baseline comparison passed. Four legacy core source files are 1,988
bytes smaller: the scalar slice and iterator APIs use
`atto.core/index_bounds`, and the historical relative-import Option and
Result APIs delegate to `atto.alloc/option_with` and `atto.alloc/result_with`.
The original 182 of 197 shared files remain pinned. The Atto-only core
share increased from 96.01% to 97.06%, and total share from 95.29% to
95.56%. These figures describe this separate branch; the path draft has
its own source audit above.

The SDK 10.0.405 Release compiler built without warnings or errors.
The 24-case scalar fixture returned 42 in the actual managed CLR, and
5,929 signed-boundary calls to emitted CIL matched an independent BigInteger
reference. The focused interpreter suite separately passed 5,947
assertions. Scalar graph SHA-256
`8412501f0fdba9410262e3f71f4c2dffb251058cdfb5393425d899194693a01a`;
CIL artifact SHA-256
`93852c864f480ebea2e48b15880972674c6fc02f42853a079347bbb3bf3bcae4`.
The 38-case relative compatibility guest exercised all 17 historical
functions, inactive callback negative controls and an affine transfer.
It returned 42 in managed CLR and macOS ARM64 NativeAOT execution.
Graph SHA-256
`93a400dee57fe074516394d65457a46393f7069e1c51d0e2e67badc9cc327b16`;
native artifact SHA-256
`c3c745b32b5ba15be87164c0f3c0a0a50bef7eb336df511f5eb4e2bae5ab3540`.
The compiler rejected a subsequent read of a transferred owner with
`NET_NOMINAL_MOVED` and emitted no guest. The repository's `--interfaces`
verification completed successfully, including the source module linker,
nominal generic tests, and all pinned library import checks.

The existing canonical pin
`126e079ff634f2f312c1483abc54b64e29d5da60` remains verified.
Common-source #732 has since landed explicit transfer syntax in the
alloc helpers, and #733 has added eight policy/source units. Consumer
pin updates require their own executable integration evidence.
The one-line scalar identity adapter retains its historical module
selector and passthrough API while nominal imports use canonical identity.

### Common vector growth policy

[Common-source #730](https://github.com/atto-lang/atto-common-source/pull/730)
head `ee860f21149ff3fc24391f2134677b314abc9b3e`, tree
`0a5748b50f71a348498fc06a8ce89fba4334309b`, adds the pure `core/vec_growth`
unit and makes the canonical `alloc/policy/vec` adapter delegate with minimum
capacity 4. The legacy JavaScript and .NET vector policies use minimum 16.
The same pure helper supports both values, preserving each geometric growth
rule and inclusive limit. Source SHA-256
`64b8910a3b49d04921b0c357dccb53ecb7a889fdd20ec643b24964c8d7e95309`,
fixture SHA-256 `4fb692306d6a8b2431068a4ce1000b4d05413a3abab5bb694db98f0ed93c5b78`.
The exact final fixture returned 42 on the JavaScript CLI, Rust Wasm and
Java launcher. The Rust and Java staged guest records share source digest
`e8e00b19da103494` and guest digest `e6648f28d2dc6164`. The canonical Vec
scalar adapter projection returned 42 through Rust Wasm and Java. The JS
scalar adapter projection executed 11,664 numeric checks across seeds 4 and
16. The actual generic Vec fixture was rejected by the tested Rust, LLVM
and Java compiler snapshots; the unchanged base generic fixture was also
rejected on all three. The tested older LLVM native compiler rejected the
new core fixture's loop profile even with its experimental scalar-loop flag.
Full generic vector execution and LLVM core execution remain unqualified.

The host evaluator passed 104,983 core-growth checks and 5,832 scalar
adapter checks, all 18 shared-policy tests, 37 layer/canonical source tests,
27 catalog checks, both Rust tool suites, strict formatting and Clippy.
The committed Mini and LLVM profile selections contain both the core helper
and its canonical alloc consumer. Guest coverage is 185 of 186 units.
Production consumer pins await independent review and trusted common-source
landing. The profile and guest results confer no physical allocator authority.

The realtime alloc gap is its preallocated trace-ring admission policy. The
candidate [common-source #702](https://github.com/atto-lang/atto-common-source/pull/702)
hoists that API to pure core source. Head
`a024a957e507ee18b2fc502ee9567cac0dc327ad`, tree
`ac0e24cd21b514ce1f818740dd0f860a1b0282b0`. Source SHA-256
`1ec34bb87573a635fd8f111912eaf76313d564c92691634c4b3701c2b7fe8565`,
fixture SHA-256 `ebc7ecfeb8faf3c335b997232f6e8f7c05f3c33bcb99c76c7ec7ff6a872ab002`.
Rust Wasm, LLVM native and Java staged guests returned 42 for the exact 18-case
fixture. The common host/profile suite passed 47 source tests and 26 profile
tests, and 183 of 184 units have shared guest fixtures. All 22 exact-head
origin jobs passed, including [byte contract](https://github.com/atto-lang/atto-common-source/actions/runs/53225541740/job/164826170489)
and [fixture identity](https://github.com/atto-lang/atto-common-source/actions/runs/53225541784/job/164826170688).
Realtime production adoption awaits independent review and trusted main landing.

### C, Mini and native Rust source adoption

The additional compiler drafts independently pin the canonical commit
`879c6b45309a144a115f7e81b001749b5c51248e`, tree
`f8857a5d1c5bd18283f8b7d277bf67745caffa1b`. Committed source audits and
baseline comparisons passed against trusted common main.

| Draft | Head / tree | Core | Alloc | Std | Qualification |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| [C #27](https://github.com/atto-lang/atto-source.c/pull/27) | `0caa5dbd6b156edccf3c946b980ccbb1867b807c` / `ca6659fdf4c59ab45ffac2a22b8ec26fd842cbd4` | 100% (10 files) | 100% (4) | 100% (4) | 35 local tests including 18 staged guests, five C header ABIs, namespace imports and C ABI imported dependency linkage. All 36 C/reference-Wasm imported guest comparisons passed at -O0 and -O2. |
| [Mini #55](https://github.com/atto-lang/atto-source.mini/pull/55) | `3ce5a35bd50198f3ccd8e940db1b0cfbb651e523` / `fcf607205027af6bdf63c0651663680f7d8ae647` | 100% (5 files) | n/a | n/a | All three exact-head origin jobs passed after freestanding shift lowering was corrected. The previous head passed 43,328 local ABI cases each on AArch64 and RV64, plus 823 each on Cortex-M4, RV32IM and RV32I. |
| [Native Rust #56](https://github.com/atto-lang/atto-source.rust/pull/56) | `6002895bb0b9a9bb937cea914118c74d7b441efa` / `e8ace0282568218a82e0b584605b59d96bd540ee` | 100% (3 files) | n/a | n/a | Rust 1.82.0 passed 124 applicable local tests and 125 with forced synchronization fallback. 6,226 emitted x86-64 guest executions under local Unicorn across baseline, optimized, state-machine and CLI paths. |

C source bytes grew from zero to 28,062 at head
`1893106e62dd8228536e75332bbd7125dc70ec91`, then to 32,205 with the additional
canonical cell, hash, identity, math and performance probe ID units. All eighteen
shared portable units are allocation-free policy or scalar implementations. Each canonical upstream guest
was executed again through a registered namespace import in the normal
compiler entry point. Native generated C and the reference Wasm both returned
42, at both C optimization settings. Five header ABIs and an additional C ABI
unit calling an imported pure helper linked successfully. Hosted resource
providers require further qualification. Mini's shared core grew from 55 to 698
bytes with a validated named import of `PerfIds`, then to 1,638 bytes by adding
`core.html_text_width_v1`, and to 3,571 bytes with `core.budget_growth_v2` and
`core.u32_endian`. The compiler supports short-circuit comparison predicates,
typed scalar `let` declarations, bitwise AND and checked-count logical shifts,
and five-argument pure helpers. The exported entry retains its four-argument
limit. At head `ebdfe41a164e4a6c4df01cbda668f5be047a4b50`, actual emitted target ELF
images ran using Unicorn 2.1.4 and LLD on macOS with local pyelftools 0.32. Each AArch64/RV64 suite included 37,044
canonical capacity matrix cases, ten extreme capacity cases, 2,044 byte-lane
checks, 519 cases for each packing order, 2,609 HTML sizing cases and direct
checked-failure cases. The Clang/LLD C32 runs executed every sampled fixture
through the direct target ABI. AVR/MSP430 C16 grammar and data-model assertions
passed locally at that head. The succeeding freestanding shift fix
`3ce5a35bd50198f3ccd8e940db1b0cfbb651e523` changes C shift lowering and adds
boundary vectors for counts 31, 32 and 33. Its library and lock Git trees are
unchanged from the source-audited predecessor. All three current-head origin
jobs passed: [native-stage0](https://github.com/atto-lang/atto-source.mini/actions/runs/53240100102/job/164873123724),
[rust-quality](https://github.com/atto-lang/atto-source.mini/actions/runs/53240100088/job/164873124066),
and [cross-linux](https://github.com/atto-lang/atto-source.mini/actions/runs/53240100102/job/164873123967).
The current direct ABI fixture matrix contains 6,311 cases each on AArch64/RV64
and 829 each on Cortex-M4, RV32IM, RV32I, AVR and MSP430; the cross job gates
those target executions. The capacity policy makes no physical allocation. The HTML sizing head
`7e949577685ea89ed411aacd6e1a1a17c3b22b7` passed origin
[native-stage0](https://github.com/atto-lang/atto-source.mini/actions/runs/53236905860/job/164862922046)
and [rust-quality](https://github.com/atto-lang/atto-source.mini/actions/runs/53236905932/job/164862922782).
Its [cross-linux run](https://github.com/atto-lang/atto-source.mini/actions/runs/53236905860/job/164862922515)
completed the emitted AArch64/RV64 and C32 execution steps, with remaining steps in progress at observation.
The earlier two probe cases returned 42 and 110 on both
targets, and all three origin jobs passed at head
`04a664e25691b2715d9793a58ee01f524c3b22b7`.
The [native-stage0 job](https://github.com/atto-lang/atto-source.mini/actions/runs/53229633501/job/164839419526)
verified the trusted pin and logged both import-reachability and probe-ID native
guest pass markers. The [cross-linux job](https://github.com/atto-lang/atto-source.mini/actions/runs/53229633501/job/164839419712)
repeated the 1,104 AArch64/RV64 ABI cases. The [rust-quality job](https://github.com/atto-lang/atto-source.mini/actions/runs/53229633481/job/164839419116)
passed the dependency, quality and profile checks. The Mini allocator and hosted profiles have
no registered providers. The independent native Rust compiler grew from zero
in-scope source bytes to 698, then to 1,642 by linking the canonical u32
byte-lane namespace beside the identity and probe-ID units. The current head
executed 6,164 imported byte-lane and packing cases across baseline and
optimized compilation (3,082 vectors each, including the canonical 500-step
sequence), 32 checked bitwise/first-fault cases, 20 previous core cases, four
state-machine start/resume cases and six additional CLI comparisons using
actual x86-64 ELF output under local Unicorn. Success returned eight-byte
values, and invalid shift distances returned status 75 with empty stdout.
The prior head `73e418e39cfb41f2a3e83db9667bedf9de6dcafb` passed all ten origin
checks, including [native guest execution](https://github.com/atto-lang/atto-source.rust/actions/runs/53231110588/job/164844163077),
[source ownership](https://github.com/atto-lang/atto-source.rust/actions/runs/53231110986/job/164844165047),
and [mixed-width execution](https://github.com/atto-lang/atto-source.rust/actions/runs/53231110986/job/164844164994).
The latest head `6002895bb0b9a9bb937cea914118c74d7b441efa` also passed all ten
origin jobs. Current [native Linux execution](https://github.com/atto-lang/atto-source.rust/actions/runs/53240221791/job/164873509444),
[source ownership](https://github.com/atto-lang/atto-source.rust/actions/runs/53240222001/job/164873510559),
[host](https://github.com/atto-lang/atto-source.rust/actions/runs/53240222001/job/164873510322),
[mixed width](https://github.com/atto-lang/atto-source.rust/actions/runs/53240222001/job/164873510675),
and [scheduler model](https://github.com/atto-lang/atto-source.rust/actions/runs/53240221650/job/164873509309)
checks are recorded separately from local emulator execution. The Wasm compiler
`atto-source.rs` has its own source pins.

The upstream [C profile draft #704](https://github.com/atto-lang/atto-common-source/pull/704)
head `0fe8cb4040bd2e1f52e33a774771454c67e2f765`, tree
`99148f891bedb574701724e2c877acbfa232a47c`, adds the general-domain C source selection.
It passed 27 catalog profile checks, 40 tool unit/integration tests and
strict Clippy. The prospective profile selects 82 source candidates and
marks execution `NOT_EXECUTED`. All 20 exact-head origin checks passed,
including [byte contract](https://github.com/atto-lang/atto-common-source/actions/runs/53229789950/job/164839918961)
and [fixture identity](https://github.com/atto-lang/atto-common-source/actions/runs/53229790129/job/164839919673).
Consumer profile enforcement awaits the trusted common-source landing. The selected 13 C units have separate
actual guest evidence as recorded above.

### Remaining repositories without a library inventory

At the exact default-branch commits in the January 2 table, the README status
of CompCert, Haskell, Lean and OCaml identifies a fail-closed scaffold. GCC,
MLIR, QBE and Zig likewise have a fail-closed default compiler with an explicit
hosted archive-session preview driven by the trusted LLVM checker. Their first
shared source admission requires a qualified scalar compiler path; a preview
archive-session guest alone provides no general library compiler evidence.
Wasmtime identifies itself as an execution host using the `atto-source.rs`
source compiler. It consumes that producer's canonical library selection via
compatible compiled Wasm artifacts. Host ABI and runtime permission evidence
remain host-specific. The C and native Rust initial adoption drafts above
remove two of the previously zero-source compiler cases once admitted.

## Next implementation sequence

This sequence applies to the current reviewed compiler and common-source
heads. Each implementation change gets a focused draft PR, an exact
committed-tree source audit, and the highest executable verification
supported by that compiler. Consumer production pins follow trusted
common-source commits.

### Common contract and remaining duplication

1. Refresh the repository inventory, main hashes, open draft status and
   generated profile results. Recompute shared core, alloc and std bytes
   against the same audited inventory rules.
2. Review common-source #730's parameterized vector growth API and land it
   through the common repository's ordinary review process. Pin its
   exact source and guest bytes after landing.
3. Adopt the floor-16 vector growth helper in JavaScript and .NET, preserving
   their historical capacity behavior and generic ownership API. Run
   scalar boundary and full generic guest tests where supported.
4. Qualify the full canonical generic Vec fixture across Rust, Java,
   LLVM, .NET and JavaScript. Reduce any failure to an actual missing
   language or ownership feature before changing source.
5. Track common-source #702's trace-slot policy through trusted landing.
   Adopt the shared pure policy in Realtime and other preallocated trace
   buffers with the same bounded capacity and drop accounting.
6. Track common-source #704's C selection through trusted landing.
   Verify the dependency-closed C profile against the 13 qualified units
   and broaden it only with compiled guest evidence.
7. Reconcile the remaining .NET Result, Option, iteration, slice and
   identity compatibility sources against their canonical declarations.
   Keep any required compiler intrinsic or legacy public ABI in a small
   forwarding surface.
8. Compare .NET arena's old scalar subset with the canonical alloc arena,
   executing the existing 169 boundary pairs and full checked-lifecycle
   guests before consolidating the source.
9. Evaluate Java's remaining large hosted modules and share pure request,
   buffer and logging policies wherever their API and behavior coincide.
   Preserve target-specific host implementations.
10. Carry Java's reviewed shared parser, library source and import updates
    into Graal. Verify its actual Java and native-image host paths separately.

### Compiler and target admission

11. Expand the bootstrap Atto compiler profile from its already shared
    core and alloc foundations, using stage-0 and self-hosted guest
    execution to qualify each additional std dependency.
12. Expand the C backend from the trusted dependency-closed scalar
    profile and verify portable C99 code generation, signed bounds and
    diagnostic rejection on actual generated guests.
13. Add native Rust and Mini units incrementally with separate capability
    selections and actual guest execution evidence.
14. Resolve Rust Wasm's remaining registry and source fixture discrepancies.
    Run the same canonical guests through Wasm and check the instantiated
    module's result and imports.
15. Expand LLVM, Cranelift and Forge on their existing native compilation
    paths, sharing core numerics, comparison and range functions before
    allocator or host-dependent modules.
16. Expand HDL using a pure bounded profile. Test elaborated/simulated
    arithmetic, storage admission and finite-state properties with its
    existing HDL toolchain.
17. Finish Realtime's allocation-free policy adoption and run the
    supported closed-kernel and imported guest paths independently.
18. Qualify browser-hosted JavaScript execution, the Wasmtime artifact
    consumer and the Wasm runtime as their own host profiles, recording
    producer and host identities for compiled guest evidence.
19. Establish real typed source or checked-IR entry points for GCC, MLIR,
    QBE and Zig. Start with a small dependency-closed core guest and
    an unavailable-library diagnostic.
20. Establish the same admission milestone for CompCert, Haskell, Lean
    and OCaml as each compiler exposes a supported source or IR path.

### Long-term maintenance

21. Document per-layer dependency rules and classify each remaining local
    file by its required intrinsic, ABI, bootstrap, host, or target
    capability. Consolidate identical semantics in common-source.
22. Compare the library's public API surface, integer widths, panic and
    allocation-failure behavior across profiles. Use identical contract
    fixtures with backend-specific execution runners.
23. Exercise alloc failure, ownership transfers, destruction and target
    limits through actual compilers and runtimes; require reproducible
    evidence for every claimed allocation profile.
24. Qualify hosted std I/O, filesystem, time, scheduling and networking
    against declared capability boundaries and the corresponding native
    host contracts. Keep shared lexical and admission logic in common.
25. Maintain dependency-closed profile manifests and reproducible lock
    updates as routine CI. Require exact head/tree audit, actual
    fixture execution for claimed support, and the origin merge checks
    before reviewed drafts are integrated.

## Default-branch inventory

The 2026-12-12 snapshot inspected 14 default-branch Git trees and found no
tracked `vendor/atto-stdlib/lock.json` at those heads. The public snapshots below
use the same path-based inventory as the audit and count regular tracked files.
Some files are source candidates. Compiler registration, target capabilities
and guest execution are established by their own evidence.

| Public backend and commit | Git tree | `.atto` files in core / alloc / std | Legacy `.ores` files |
| --- | --- | --- | ---: |
| [java](https://github.com/atto-lang/atto-source.java/tree/b9bcec1a450bc28f377b935b7d848835927ff8c1) | `3d081e3448b0ec0f5dd03be374d6dbb130a26700` | 21 / 28 / 69 | 6 |
| [llvm](https://github.com/atto-lang/atto-source.llvm/tree/3145d0146c0ea441d747742082737eff1556042e) | `0e40441ae78b73e40bf00686327e06601f50d8c7` | 29 / 29 / 46 | 1 |
| [rs](https://github.com/atto-lang/atto-source.rs/tree/b66761aa5fa12b1b2fd11194641a936b194d1b4c) | `48ae8d2b22184e41fb709955f6ce860524aa789d` | 24 / 11 / 29 | 0 |
| [cranelift](https://github.com/atto-lang/atto-source.cranelift/tree/98cec193af13757bdd8522d488104cc9bb92f433) | `82aa4ebd918230628c162fff83f20934c336d4c4` | 20 / 7 / 27 | 0 |
| [net](https://github.com/atto-lang/atto-source.net/tree/6e94e3e7362690913ed48d18d2cc5bfccc761f07) | `3cf821dc2020bd3314d59ae4017c509fb2d4244e` | 27 / 10 / 36 | 4 |
| [js](https://github.com/atto-lang/atto-source.js/tree/10f7f4fcbd741247c7d59143aea738829195e461) | `d74764fe30e264055064d61c48e78d1c56ee1a75` | 23 / 8 / 25 | 0 |
| [wasm](https://github.com/atto-lang/atto-runtime.wasm/tree/093fe901b9643d7e68be97167c3c3844b93909f2) | `359642baf6968be1eba3fc1e4260c529404e3495` | 20 / 8 / 37 | 0 |
| [forge](https://github.com/atto-lang/atto-source.forge/tree/97af4041a9b5b52725cbd3bf5b75f2d68aa7b7ed) | `0ab56614020d77190023aa7f767d55fbc5c4e974` | 20 / 8 / 31 | 0 |
| [hdl](https://github.com/atto-lang/atto-source.hdl/tree/a6b2d268346af2b441f39ef6ff759ec6e1192280) | `f923bb935464dadd3b8767a4984c9af70ef2422d` | 21 / 5 / 22 | 0 |
| [realtime](https://github.com/atto-lang/atto-source.realtime/tree/2aa12750627d2d1008596706939468f4a2f38a33) | `f38e9cdde52e37f04677d3abf0f031722e7d0cf2` | 8 / 1 / 4 | 0 |
| [atto](https://github.com/atto-lang/atto-source.atto/tree/8b8c952070051761700b45ab85eae0a658c3c725) | `add03ba3e81d231cbc779e45066908bc96efdce3` | 8 / 1 / 4 | 0 |
