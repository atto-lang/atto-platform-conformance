#!/usr/bin/env bash
# Execute one corpus through the hosted bounded profiles and ordinary Wasm.
set -euo pipefail
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
export GIT_TERMINAL_PROMPT=0 CARGO_BUILD_JOBS=2 CARGO_PROFILE_DEV_DEBUG=0
fetch_tree(){
  git init -q "$1"
  git -C "$1" -c credential.helper= fetch --no-tags --depth=1 "https://github.com/atto-lang/atto-$1.git" "$2"
  git -C "$1" checkout -q --detach FETCH_HEAD
  test "$(git -C "$1" rev-parse HEAD)" = "$2"
  test "$(git -C "$1" rev-parse 'HEAD^{tree}')" = "$3"
  git -C "$1" log -1 --format='%H %T'
}
fetch_tree source.rs 530e6ded1869224456852a08d9862200078673e0 e8ed6c931a3d16dbbb0ae164bd52cefb2f741b54
# Keep the native C++ build in its own job, using the same corpus revision.
if [[ "${1:-}" == forge ]]; then
  fetch_tree source.forge bf009789bf2915f0b5ac3f96b0dcc26b77ada92a 197a74ef8708d97cc9cdf6e37af685247787707c
  cmake -S source.forge -B build -DCMAKE_BUILD_TYPE=Release -DBUILD_TESTING=OFF
  cmake --build build --target oresforge -j2
  mkdir batch
  for suite in bounded-fp64-array bounded-fp64-tensor fp64-network fp64-runtime-index; do
    ATTO_FP64_EXPORT="$work/batch" node "source.rs/tests/$suite.mjs"
  done
  for cc in gcc clang; do
    python3 source.forge/verification/fp64/guest.py build/oresforge batch "$cc"
  done
  exit 0
fi
[[ "$#" == 0 ]] || exit 2
fetch_tree source.llvm 973507b844d20f895ae8e56241ce9fe40a5da598 2a9504490ad826726f08dba2d66f36e5c1c16da9
fetch_tree source.js 5dbc71f41e0b43e73e2107156f053669019c2e43 21c35be00313af8ee2a0842944878ad3b8c2434e
fetch_tree source.java 830a021d60cf190f0ce602bd1e06a8bb61319bad f3446183d0c99d65e4f90fa0733aef971a2fd254
fetch_tree source.net 42bacd20cae4ae5d02a388657df4ecb37ae80f4b 887054ffd25a04598b4eb79cfb1a0f989fc2c3db
fetch_tree tensor f55107ec0c841da1b73d16eb218e4090446e8869 152b81e5424fb93c4fd3ab469614e83325c82b49
(cd source.rs && cargo build --locked --bin attoc)
(cd source.llvm && cargo build --locked --bin atto-llvm)
(cd source.net && dotnet build compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj -c Release)
mkdir batch profile
ln -s "$work/source.java/src/main/java/dev" profile/dev
java_bin="${JAVA_HOME_21_X64:?JDK 21 required}/bin"
"$java_bin/javac" -proc:none -sourcepath profile -d classes source.java/verification/fp64/FP64Guest.java
(
  cd source.rs
  for suite in bounded-fp64-array bounded-fp64-tensor fp64-network fp64-runtime-index; do
    node "tests/$suite.mjs"
    ATTO_JS="$work/source.js/src/bounded-fp64.mjs" node "tests/$suite.mjs"
    ATTO_FP64_EXPORT="$work/batch" node "tests/$suite.mjs"
    if [[ "$suite" != fp64-runtime-index ]]; then
      ATTO_LLVM="$work/source.llvm/target/debug/atto-llvm" node "tests/$suite.mjs"
    fi
  done
)
python3 source.rs/tests/fp64-index-llvm.py source.llvm/target/debug/atto-llvm batch
"$java_bin/java" -cp classes FP64Guest "$work/batch" 142 16
(cd source.net && python3 verification/fp64/guest.py compiler/Atto.Cil.Compiler/bin/Release/net8.0/Atto.Cil.Compiler.dll "$work/batch")
# Runtime shape and explicit pullback coverage is specific to the Rust/Wasm path.
(cd tensor && node tests/fp64-dense.mjs "$work/source.rs/target/debug/attoc")
