#!/usr/bin/env bash
# Compares proxies. Input lines: NAME <tab> ADDRESS <tab> COMMAND [<tab> WARM-UP SECONDS]. See README.md.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
lab="${PROXY_LAB:-$here/target/release/proxy-lab}"
out="$(mktemp -d)"
trap 'rm -rf -- "$out"' EXIT
cat > "$out/proxies"
failed=0
# Rounds are outermost, so a slow minute on the machine hits every proxy and not just one.
for ((round = 1; round <= ${ROUNDS:-3}; round++)); do
  for size in ${SIZES:-1024 65536}; do
    while IFS=$'\t' read -r name addr command warm; do
      [[ -n "$name" ]] || continue
      read -ra argv <<<"$command"
      if "$lab" load --with-origin --proxy "$addr" --target "${TARGET:-/a}/bytes/$size" --size "$size" \
        --clients "${CLIENTS:-64}" --secs "${SECS:-3}" --warm "${warm:-${WARM:-0.5}}" -- "${argv[@]}" </dev/null >"$out/run"; then ok=true; else ok=false; failed=1; fi
      [[ -s "$out/run" ]] || { echo "$name did not run" >&2; continue; }
      jq -c --arg name "$name" --argjson size "$size" --argjson ok "$ok" '. + {name: $name, size: $size, ok: $ok}' "$out/run" >>"$out/all"
    done <"$out/proxies"
  done
done
echo '| Proxy | Body | Requests/s | p50 ms | p99 ms | Proxy CPU µs/request | Errors | Runs |'
echo '|---|--:|--:|--:|--:|--:|--:|--:|'
jq -rs 'def mid: sort | .[length / 2 | floor];
  group_by([.size, .name])[] | "| \(.[0].name) | \(.[0].size) | \(map(.rps) | mid) | \(map(.p50_ms) | mid) | \(map(.p99_ms) | mid) | \(map(.cpu_us_per_request) | mid) | \(map(.errors) | add) | \(length) |"' "$out/all"
exit "$failed"
