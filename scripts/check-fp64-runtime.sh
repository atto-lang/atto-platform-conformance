#!/usr/bin/env bash
# Execute bounded profiles and the shared dense tensor and tape programs.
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
[[ "$#" -le 1 ]] || exit 2
mode="${1:-all}"
case "$mode" in
  all|nativeaot|forge|dense-js|dense-java|dense-forge) ;;
  *) exit 2 ;;
esac
if [[ "$mode" != dense-js ]]; then
  fetch_tree source.rs a7e22230fd8578b5c8839e6e414c00593e9a0b9a e158b6464ffff9e33678f45da932ee97633abd36
fi
if [[ "$mode" == forge || "$mode" == dense-forge ]]; then
  undefined
fi
if [[ "$mode" == all || "$mode" == dense-js ]]; then
  fetch_tree source.js 6d09553458a3c84ea73d670021ba361a700b87c0 601a38851cfe66739f9446756acd2c8de482044a
fi
if [[ "$mode" == all || "$mode" == dense-java ]]; then
  fetch_tree source.java 7297de65ad150ba6df8784f00162bdd52e47bebe 677b819dae85b353a9dd34db3a6090a22f7f5343
fi
if [[ "$mode" == all || "$mode" == nativeaot ]]; then
  fetch_tree source.net d689d421bfc6ca3ecfd9317431193110b13058c5 22fc5a84c7f511495559a05d2c192b52cf63730f
fi
# Keep the original bounded C++ build in its own job.
if [[ "$mode" == forge ]]; then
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
fetch_tree tensor ff926ac14656e6236a225bc3682a033833d71df0 eea75d592c94b5fe031fbe2cebce4513f1e4fcaa
fetch_tree autograd b2aa21aef2fa3b4c2cee8e6487428fd38eef28e0 34fe210b9db765e89b5d2dc6cd36d47b130591db
case "$mode" in
  dense-java) bash source.java/array-aot/native-test.sh source.rs tensor autograd; exit 0 ;;
  dense-forge) bash source.forge/array-aot/test.sh source.rs tensor autograd; exit 0 ;;
  dense-js) bash source.js/array-aot/test.sh tensor autograd; exit 0 ;;
  nativeaot) bash source.net/array-aot/test.sh source.rs tensor autograd; exit 0 ;;
esac
fetch_tree source.llvm 1dd0f913988a15bba78e624ac378706f255227be 7130aebb034f6703170a7af34227fb8aff4fd829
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
