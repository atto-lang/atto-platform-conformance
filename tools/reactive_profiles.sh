#!/usr/bin/env bash
# Disposable public checkouts, one independent execution profile per invocation.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
mode=${1:?expected js, llvm, wasm or net}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
checkout() {
    local repo=$1 rev=$2 dest=$3
    git init -q "$dest"
    git -C "$dest" -c fetch.fsckObjects=true fetch -q --depth=1 --no-tags \
        "https://github.com/atto-lang/$repo.git" "$rev"
    git -C "$dest" checkout -q --detach FETCH_HEAD
    test "$(git -C "$dest" rev-parse HEAD)" = "$rev"
    git -C "$dest" diff --exit-code HEAD
    printf '%s %s %s\n' "$repo" "$rev" "$(git -C "$dest" rev-parse 'HEAD^{tree}')"
}

case "$mode" in
    js) checkout atto-source.js 863953588eba3c39277e21f7262cbde237fe7fed compiler ;;
    llvm|wasm) checkout atto-source.llvm 94e711caea4cf1d2968919a2d0deb232860a02ae compiler ;;
    net)
        checkout atto-source.net b0e76b19079431b948bbbac4dd93b84d99c62d36 compiler
        # build.sh independently checks the three frontend Git blobs.
        checkout atto-source.llvm f488c2abba5039b1521096402bf933402cc5ab3d front ;;
    *) echo "unsupported signal profile" >&2; exit 2 ;;
esac
checkout atto-spec a37ca67490aa21c9ea5ccad0811dcfed49fb30c8 spec
node "$here/reactive_jvm.mjs" inventory spec > corpus.json
echo "fa3135a175cc2a0da560a063d9a086497529084e32c8a3c301b08a0ee56c5aa0  corpus.json" | sha256sum -c -

cd compiler
case "$mode" in
    llvm)
        rustc --edition=2021 tools/reactive_llvm.rs -o rxc
        clang++ -std=c++17 -O2 -Isrc/main/cpp -Wall -Wextra -Werror -fsanitize=address,undefined \
            -fno-sanitize-recover=all -c runtime/reactive_guest.cpp -o bridge.o ;;
    wasm)
        cargo build --offline --manifest-path frontend/Cargo.toml --lib --target-dir "$PWD/target/reactive-api"
        rustc --edition=2021 --extern atto_compiler=target/reactive-api/debug/libatto_compiler.rlib \
            tests/reactive_wasm.rs -o rx-wasm ;;
    net)
        bash tools/reactive-net/build.sh ../front ./attoc-net
        python3 tools/reactive-net/check.py ./attoc-net ../corpus.json ;;
esac
if [[ "$mode" != net ]]; then
    node "$here/reactive_profiles.mjs" "$mode" ../corpus.json
fi
git diff --exit-code HEAD
