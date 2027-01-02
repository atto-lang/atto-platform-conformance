# Locked native byte returns

This suite runs three ABI 1.2 packages on regular Linux hosts. The C
module reverses its input. The C++ module inverts every bit. The assembly
module rotates each byte left by one bit using a C descriptor and a
hidden x86-64 or AArch64 routine. The source imports the named package.
The host builds and approves the image before invocation. All three use
the same one-call guest shape, with distinct aliases, packages, exports
and parameters. The checked operation binds a package, a symbol,
the signature bytes->bytes and an independently approved image digest.
The compiler must accept only an authorized operation. Paths and process
configuration remain host inputs.

## Run

Use sibling checkouts under an absolute ROOT, a private temporary directory
on a filesystem supporting O_TMPFILE and execution, Node 22+, JDK 21+, a
C17/C++20 toolchain, OpenSSL, LLVM 19 llc, Rust and a trusted project graph.
The test uses the existing native ABI Makefile and the locked Rust manager.
It creates test grants only for fresh local images. In production a trusted
operator supplies both the digest and immutable operator lock.

```sh
set -eu
make -C "$ROOT/atto-native-deps-abi.c" test
(cd "$ROOT/atto-package.rs" && cargo build --locked)
export ATTO_LLVM_ROOT="$ROOT/atto-source.llvm"
(cd "$ROOT/atto-source.c" && cargo build --locked --features native-session-v1)
export ATTO_C_DRIVER="$ROOT/atto-source.c/target/debug/attoc-c"
export LLC=llc-19
cd "$ROOT/atto-platform-conformance/native-buffer-v1"
# Use a fresh private folder for the interpreter-only JVM dependencies.
jars=$(mktemp -d)
for artifact in truffle/truffle-api polyglot/polyglot sdk/collections sdk/nativeimage sdk/word
do
  name=${artifact#*/}
  curl -fsSL "https://repo.maven.apache.org/maven2/org/graalvm/$artifact/25.3.4.1/$name-25.3.4.1.jar" -o "$jars/$name.jar"
done
(cd "$jars" && sha256sum -c "$ROOT/atto-platform-conformance/native-buffer-v1/truffle.sha256")
export ATTO_TRUFFLE_CP=$(printf '%s:' "$jars"/*.jar)
export ATTO_TRUFFLE_CP=${ATTO_TRUFFLE_CP%:}
node check.mjs "$ROOT" "$ROOT/atto-package.rs/target/debug/atto-package"
```

Set NATIVE_IMAGE to an absolute native-image executable to add direct Java
AOT with no fallback. It runs in addition to the bytecode guest and counts
as the same compiler repository. Omit ATTO_C_DRIVER to leave C unmeasured.
The Truffle path deliberately uses JVM interpreter mode and checks the call
target identity. This cannot establish optimizing JIT or hybrid execution.
LLVM and Forge use focused native compiler drivers. Forge emits Linux x86-64
or AArch64 assembly. The C11 path uses the opt-in attoc-c executable.
The Java and Truffle guests use dedicated entries, separate from the full
language CLIs. The JS Node host runs in project mode with nativeLock set
to the absolute path of the manager’s operator lock.

## What the results mean

Each measured mode must return exact bytes for empty, binary and random
1 MiB inputs for all three packages. Rejections cover tenant grants, invalid
source, mismatched package, export and digest, incorrect framing, lock
replacement and removal of the project declaration. An executable marker
distinguishes pre-exec rejection from a late error. JS and JVM hosts must
also reject malformed helper responses and nonzero exits. The native
guests exec the manager, so their external host validates the binary
frame and exit status. No native library executes inside a guest VM.

The registry in ../native-session-v1/targets.json supplies repository names
only. This report neither imports nor grants archive session coverage.
ATTO_REQUIRE_ALL=1 fails with any unmeasured repository. Restricted targets
require separate denial tests and must never receive a regular native grant.

## Additional regular Linux compilers

With the prerequisites above, run this from the sibling checkout root.
Add GCC, CMake, Zig 0.17.1, Rust with the locked Cranelift dependencies,
and the .NET 10 SDK with Native AOT packs, Clang and zlib headers.
Use a private executable temporary directory. The build is host-native.

```sh
sh atto-platform-conformance/native-buffer-v1/check-hosts.sh "$ROOT" \
  "$ROOT/atto-package.rs/target/debug/atto-package"
```

The script builds a compiler-only checker, then six opt-in drivers. It
requires the C driver, direct JVM and independent Truffle paths too.
GCC and Zig link the checker into the host tool. External checker clients
verify the exact reply and exit status. Each backend emits its own guest.

| Host selector | Output |
| --- | --- |
| ATTO_BUFFER_NET | C# compiled with Native AOT and direct P/Invoke |
| ATTO_BUFFER_RS | oresc ELF object |
| ATTO_BUFFER_RUST | attoc-rust host assembly |
| ATTO_BUFFER_CRANELIFT | attoc-cranelift ELF object |
| ATTO_BUFFER_GCC | C11 compiled by GCC |
| ATTO_BUFFER_ZIG | Zig object |

For an individual run set a selector to an absolute directory containing
an executable named driver, then run check.mjs as above. The .NET directory
also contains native-deps/link.sh. Rust and .NET entries require the trusted
absolute ATTO_BUFFER_CHECKER. Do not enable these features in tenant builds.

All three images share a manifest, store and multi-module operator lock. Each
guest still imports one package and receives only its selected grant. The
suite tests missing, stale and cross-package authorization and each
successful call. The native launchers delegate frame decoding to the
outer host. The harness rejects malformed frames and valid data followed
by a nonzero exit. Unsupported or omitted drivers stay unmeasured.
