#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")" && pwd)
command -v z3 >/dev/null || { echo 'NOT_EXECUTED: z3 unavailable' >&2; exit 2; }
command -v cc >/dev/null || { echo 'NOT_EXECUTED: C compiler unavailable' >&2; exit 2; }
for model in graph arithmetic obligations dominance incremental call-errors dynamic-deps recursive-errors publication exhaustion; do
  output=$(z3 -T:15 "$root/$model.smt2")
  case "$model" in
    dynamic-deps) expected=$(printf 'unsat\nunsat\nsat\nsat\n');;
    exhaustion) expected=$(printf 'unsat\nunsat\nunsat\nunsat\nunsat\nunsat\nsat\nsat\nsat\n');;
    graph|dominance) expected=$(printf 'unsat\nunsat\nunsat\nsat\nsat\n');;
    arithmetic|obligations|incremental|call-errors|recursive-errors|publication) expected=$(printf 'unsat\nunsat\nunsat\nunsat\nsat\nsat\n');;
  esac
  [[ "$output" == "$expected" ]] || { printf 'FAIL %s\n%s\n' "$model" "$output" >&2; exit 1; }
  printf 'PASS %s\n%s\n' "$model" "$output"
done
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
expected='graphs=65536 comparisons=1048576 reachable_uses=851968 union_mutant_mismatches=183168'
cc -std=c11 -O2 -Wall -Wextra -Werror "$root/dominance-exhaustive.c" -o "$tmp/normal"
[[ $("$tmp/normal") == "$expected" ]]
cc -std=c11 -O1 -g -Wall -Wextra -Werror -fsanitize=undefined -fno-sanitize-recover=all "$root/dominance-exhaustive.c" -o "$tmp/ubsan"
[[ $("$tmp/ubsan") == "$expected" ]]
printf 'PASS dominance normal and UBSan: %s\n' "$expected"
expected='graphs=65536 cases=1048576 checks=3145728 union_checks=16777216 direction_mutant=365056'
cc -std=c11 -O2 -Wall -Wextra -Werror "$root/invalidation-exhaustive.c" -o "$tmp/invalidation"
[[ $("$tmp/invalidation") == "$expected" ]]
cc -std=c11 -O1 -g -Wall -Wextra -Werror -fsanitize=undefined -fno-sanitize-recover=all "$root/invalidation-exhaustive.c" -o "$tmp/invalidation-ubsan"
[[ $("$tmp/invalidation-ubsan") == "$expected" ]]
printf 'PASS invalidation normal and UBSan: %s\n' "$expected"
for model in dynamic-deps recursive-errors publication exhaustion; do
  case "$model" in
    dynamic-deps) expected='graphs=512 row_edits=12288 input_masks=8 node_checks=294912 retained=36096 omitted_edit_mutant=28416';;
    exhaustion) expected='states=45 transitions=315 accepted=96 epoch_exhaustion=18 serial_exhaustion=6 wrong_id=48 stale_epoch=27 aba_mutant=30 wrap_mutant=18';;
    publication) expected='states=94 transitions=752 accepted=337 stale_denials=76 cache_revocations=24 mutant_violations=100';;
    recursive-errors) expected='graphs=512 assignments=4096 routine_checks=6291456 one_round_mutant=751872';;
  esac
  cc -std=c11 -O2 -Wall -Wextra -Werror "$root/$model-exhaustive.c" -o "$tmp/new"
  [[ $("$tmp/new") == "$expected" ]]
  cc -std=c11 -O1 -g -Wall -Wextra -Werror -fsanitize=undefined -fno-sanitize-recover=all "$root/$model-exhaustive.c" -o "$tmp/new-ubsan"
  [[ $("$tmp/new-ubsan") == "$expected" ]]
  printf 'PASS %s normal and UBSan: %s\n' "$model" "$expected"
done
command -v rustc >/dev/null || { echo 'NOT_EXECUTED: rustc unavailable' >&2; exit 2; }
rustc --version
rustc --edition=2021 -D warnings -C overflow-checks=yes -O "$root/exhaustion-reference.rs" -o "$tmp/exhaustion-rust"
expected='states=45 transitions=315 accepted=96 epoch_exhaustion=18 serial_exhaustion=6 wrong_id=48 stale_epoch=27'
[[ $("$tmp/exhaustion-rust") == "$expected" ]]
printf 'PASS exhaustion Rust: %s\n' "$expected"
