#!/usr/bin/env bash
# Hosted compilation of the canonical core arithmetic, not a bare-metal link.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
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
fetch_tree common-source 57089615b61268a35836fdd147e6de3551429a43 52d130c7a59d44227e41f8b2a0ea15683edfe13b
fetch_tree source.js 5dbc71f41e0b43e73e2107156f053669019c2e43 21c35be00313af8ee2a0842944878ad3b8c2434e
fetch_tree source.llvm 1dd0f913988a15bba78e624ac378706f255227be 7130aebb034f6703170a7af34227fb8aff4fd829
fetch_tree source.rs a7e22230fd8578b5c8839e6e414c00593e9a0b9a e158b6464ffff9e33678f45da932ee97633abd36
# Both the embedded library text and the versioned vendor source must
# agree with the library contract used by these guests.
cmp common-source/stdlib/core/fp64_storage.atto source.rs/library/core/fp64_storage.atto
cmp common-source/stdlib/core/fp64_storage.atto source.rs/vendor/atto-stdlib/upstream/stdlib/core/fp64_storage.atto
cmp common-source/stdlib/alloc/arena.atto source.rs/vendor/atto-stdlib/upstream/stdlib/alloc/arena.atto
(
  cd common-source
  rustc --edition=2021 --test -D warnings tests/stdlib_profiles.rs -o "$work/profiles"
  "$work/profiles"
  node src/library-layers.mjs
  node --test tests/library-layers.test.mjs
  python3 tests/test_library_profiles_contract.py
)
suite="$root/tests/fp64-core-guest.mjs"
node "$suite" common-source js source.js/src/program-v2.mjs
(cd source.llvm && cargo build --locked --bin atto-llvm)
node "$suite" common-source llvm source.llvm/target/debug/atto-llvm
(cd source.rs && cargo build --locked --bin attoc)
node "$suite" common-source wasm source.rs/target/debug/attoc
