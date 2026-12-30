# Regex dispatch qualification

Use trusted local checkouts. The harness executes the JavaScript compiler and
compiles local verification sources. No network downloads or credentials are used.

    node tests/regex-bang-js-guest.mjs /path/to/js
    node tests/regex-native-bridge.mjs /path/to/js /path/to/rs /path/to/llvm /path/to/java

The bridge requires Node 22+, rustc, a Linux C++20 compiler with ASan/UBSan
(default g++, override CXX), and a Java 21 runtime with jdk.compiler.
The following revisions were used for the local comparison.

| Source | Revision |
| --- | --- |
| atto-source.js | 18d14530909315a52c524f1a62aa4312553e8e46 |
| atto-source.rs | f6fa52772fb1a811296cebf79539462cd7e15b9e |
| atto-source.llvm | 7eec9875a5c5787e91f6b044c32eb16d23d3e9f3 |
| atto-source.java | 50199659c4c5e5a3073d5f9d92130bb784376db8 |

The JavaScript frontend checks Atto source and recompiles JSON IR. The harness
consumes only the fixture subset (literal strings or decimal i64 interpolation,
constant int arms). It converts the joint dispatch table into one Boolean
acceptance vector per winner, including fallback. Splitting the surrogate gap
preserves the original transition column. Each valid input must select exactly
one arm and return the independently specified integer. Each nonempty input
must also exhaust a budget one scalar below its length on every vector.

The test builds 14 registry examples and two 503-input classifiers (ordinary
and ordered). All 1,020 results per target must agree. The kernel source blobs
are pinned before extracting their implementation prefixes. An upstream change
requires review and requalification. A compiler error, mismatched result or
short run fails the command.

This tests execution of a shared lowering. It cannot establish independent
parsing, native Atto CLI support, binary ABI stability, captures, Graal AOT,
or end-to-end cross-backend parity. The C++ test uses the LLVM repository's
kernel and does not generate LLVM IR. Keep these results separate from
per-backend guest admission in the registry.
