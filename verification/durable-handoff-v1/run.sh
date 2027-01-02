#!/usr/bin/env bash
# The three paths must name the exact compiler builds under test.
set -euo pipefail
: "${ATTO_JAVA_CP:?absolute Java classpath}" "${ATTO_NET_COMPILER:?}" "${ATTO_CRANELIFT_COMPILER:?}"
here=$(cd -- "$(dirname -- "$0")" && pwd)
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
replay="$here/../../tests/durable-counter-native-replay.mjs"
node "$replay" cranelift "$ATTO_CRANELIFT_COMPILER" --handoff-to "$dir/cranelift"
node "$replay" net "$ATTO_NET_COMPILER" --handoff-to "$dir/net"
node "$replay" java "$ATTO_JAVA_CP" --handoff-to "$dir/java"
cargo run --locked --manifest-path "$here/Cargo.toml" --target-dir "$dir/target" -- "$dir"
