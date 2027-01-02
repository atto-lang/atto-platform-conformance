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
fetch_tree source.rs a7e22230fd8578b5c8839e6e414c00593e9a0b9a e158b6464ffff9e33678f45da932ee97633abd36
# Keep the native C++ build in its own job, using the same corpus revision.
if [[ "$#" == 1 && "$1" == forge ]]; then
  fetch_tree source.forge a597a05744c99858b746126d4f070104b65847ad 2a7131fcd9e2ca84ffecc2b2895034c393f8d6f3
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
fetch_tree source.net d689d421bfc6ca3ecfd9317431193110b13058c5 22fc5a84c7f511495559a05d2c192b52cf63730f
fetch_tree tensor 21b53a4b9843ce48b6ef063e628a530043db402a d6b53c9d4586cb20a0560bbb853119a474fecaef
fetch_tree autograd b2aa21aef2fa3b4c2cee8e6487428fd38eef28e0 34fe210b9db765e89b5d2dc6cd36d47b130591db
if [[ "$#" == 1 && "$1" == nativeaot ]]; then
  bash source.net/array-aot/test.sh source.rs tensor autograd
  exit 0
fi
[[ "$#" == 0 ]] || exit 2
fetch_tree source.llvm 1dd0f913988a15bba78e624ac378706f255227be 7130aebb034f6703170a7af34227fb8aff4fd829
fetch_tree source.js 8902ed912a31092344354b33309b4e12a7902929 9a268bad315f9b0686f46bbda4d9be7c76270685
fetch_tree source.java aa01b8fc4849694cf1c2360a3ad9f0ae6da8f990 281732c5ef90fd07497950695dbbdf848029b3b1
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
# Also run the dense corpus with the checked Rust frontend.
bash source.llvm/array-aot/build.sh source.rs "$work/atto-llvm-array"
node source.llvm/array-aot/lifetime.mjs "$work/atto-llvm-array"
(
  cd tensor
  node tests/fp64-dense.mjs "$work/source.rs/target/debug/attoc" wasm
  node tests/fp64-dense.mjs "$work/source.rs/target/debug/attoc" esm
  node tests/fp64-dense.mjs "$work/atto-llvm-array" llvm
)
(
  cd autograd
  node test/fp64-tape.mjs "$work/source.rs/target/debug/attoc" wasm "$work/tensor"
  node test/fp64-tape.mjs "$work/source.rs/target/debug/attoc" esm "$work/tensor"
  node test/fp64-tape.mjs "$work/atto-llvm-array" llvm "$work/tensor"
)
