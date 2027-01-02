#!/usr/bin/env bash
set -euo pipefail
# Public immutable source checkouts only; no tokens or private dependency fetches.
root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
fetch_exact() {
  local repo="$1" sha="$2" tree="$3" dir="$4"
  git init -q "$dir"
  git -C "$dir" remote add origin "https://github.com/atto-lang/$repo.git"
  git -C "$dir" fetch --quiet --depth=1 origin "$sha"
  git -C "$dir" checkout --quiet --detach FETCH_HEAD
  test "$(git -C "$dir" rev-parse HEAD)" = "$sha"
  test "$(git -C "$dir" rev-parse HEAD^{tree})" = "$tree"
  test -z "$(git -C "$dir" status --porcelain)"
  printf '%s %s %s\n' "$repo" "$sha" "$tree"
}
fetch_exact atto-source.js 475778d7555cdc4bc0f1980f798ecae26dbbbea7 dcd236873edd3314c271be5d98f3f508bfc1dee3 "$tmp/js"
fetch_exact atto-source.forge 92e14cb0d3be4b68f1a054df50cd204223884b50 9200cf4c32ff75d598688d21e600477c781fe318 "$tmp/forge"
node -e 'if (+process.versions.node.split(".")[0] < 22) process.exit(1)'
node --version
rustc --version
c++ --version | head -n 1
cmake -S "$tmp/forge" -B "$tmp/build" -DBUILD_TESTING=OFF -DCMAKE_BUILD_TYPE=Release
cmake --build "$tmp/build" --target forge_scalar --parallel 2
export ATTO_NODE="$(command -v node)"
export ATTO_JS_CHECK="$tmp/js/bin/oreslang-jsc.mjs"
export ATTO_FORGE_CHECK="$tmp/build/forge_scalar"
cd "$root"
cargo test --locked --test portable_check -- --ignored --nocapture
