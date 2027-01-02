# Native scalar dependency graph

Run against real Linux binaries with Bash, GNU coreutils, Node.js, jq and
a C linker. Supply the oresc native compiler from
[atto-source.rs #2640](https://github.com/atto-lang/atto-source.rs/pull/2640)
and the CLI from [atto-index.rs #265](https://github.com/atto-lang/atto-index.rs/pull/265).
The proposed protocol is in [atto-spec #1404](https://github.com/atto-lang/atto-spec/pull/1404).

```sh
bash run.sh /absolute/path/to/oresc /absolute/path/to/atto-index
bash scale.sh /absolute/path/to/oresc /absolute/path/to/atto-index 1000
```

The fixture keeps sources in a temporary copy. A shared base exports a
different function for each arm of a diamond. Both arms live in one package
and export the same member name. The wrapper uses distinct aliases.
The independent Node checker reconstructs symbols, semantic and linkage
digests, compact v3 header bytes, pair pins and the entire v4 projection
for the fixture. It never compiles or interprets a guest.

| Build | Expected result | Units requiring code generation |
| --- | --- | --- |
| Cold | 42 | All five |
| Warm | 42 | None |
| Private edit to a called function | 43 | Base |
| Incompatible call after arity edit | Rejected | No generation published |
| Repaired caller | 44 | Base and left arm |
| Independent clean rebuild | 44 | All five |

The test compares the cold receipt ID with the ID stored by AttoIndex,
checks the transitive pin changes independently of code generation,
executes each successful link and compares the final object files and
executable byte for byte. Byte equality is for one deterministic toolchain.

The scale run uses 10 distinct packages per application with 1 body edit
per group. It verifies every cold and edited program and the exact set of
objects reused. Times are cumulative wall milliseconds for compiler and
linker invocations, excluding fixture creation and index queries. The
1000-package run contains 100 independent graphs. It does not test one
1000-module link or provide evidence for other compiler backends.

Run `bash edit-subsets.sh /path/to/oresc /path/to/atto-index` with the
same tools to enumerate all 32 subsets of five specified body edits.
Each edit adds one to the guest result. Every subset starts from the
same baseline. Compare selection, program behavior, every object,
executable bytes and all receipt facts except the reuse action against
a clean build. This finite test covers this fixture and these edits only.
