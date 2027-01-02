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
fetch_tree common-source fbbfbdc297f3a97c4a837ce4ee0d8e092fadf044 98c5ef53bbde7d3be72921b4e3beea479c6c57f7
fetch_tree source.js 5dbc71f41e0b43e73e2107156f053669019c2e43 21c35be00313af8ee2a0842944878ad3b8c2434e
fetch_tree source.llvm 973507b844d20f895ae8e56241ce9fe40a5da598 2a9504490ad826726f08dba2d66f36e5c1c16da9
fetch_tree source.rs 530e6ded1869224456852a08d9862200078673e0 e8ed6c931a3d16dbbb0ae164bd52cefb2f741b54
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
