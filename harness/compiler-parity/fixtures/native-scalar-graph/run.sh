#!/usr/bin/env bash
# Linux. Compare real linked programs and the independent index's selections.
set -euo pipefail
fixture=$(realpath "$(dirname "$0")")
compiler=$(realpath "$1")
index=$(realpath "$2")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp "$(dirname "$0")"/*.atto "$(dirname "$0")/plan.toml" "$work/"
cd "$work"
build() { "$compiler" --build-scalar plan.toml "$@"; }
impact() { "$index" scalar-impact "$@"; }
expect() {
    local status=0
    "$1/program" || status=$?
    test "$status" = "$2"
    test "$(sha256sum "$1/program" |cut -d' ' -f1)" = "$(jq -er .program_sha256 "$1/receipt.json")"
}
base=zed:@acme.math.base:common.math
left=zed:@acme.compute.arms:sides.left
right=zed:@acme.compute.arms:sides.right
root=zed:@acme.compute.root:both
old=$(build cold)
expect cold 42
node "$fixture/verify.mjs" cold
jq -e --arg l "$left" --arg r "$right" --arg b "$base" '
    .units[$l].calls == {($b):["a"]} and .units[$r].calls == {($b):["b"]} and
    (.units|length)==5 and all(.units[]; .action=="compiled")' cold/receipt.json >/dev/null
id=$(impact --save-graph history.db cold/receipt.json | jq -er .snapshot)
test "$id" = "$old"
build warm cold "$id" >/dev/null
expect warm 42
jq -e 'all(.units[]; .action=="reused")' warm/receipt.json >/dev/null
impact --graph cold/receipt.json warm/receipt.json | jq -e '.recompile==[] and (.relink|not)' >/dev/null

# One body changes. Both arms need new pins but neither contains that body.
sed -i 's/x + 1/x + 2/' base.atto
build body cold "$old" >/dev/null
expect body 43
impact --from-graph history.db "$id" body/receipt.json >impact.json
jq -e --arg b "$base" --arg l "$left" --arg r "$right" --arg t "$root" '
    .recompile==[$b] and .relink and .refresh_pins==(["app",$l,$r,$t]|sort)' impact.json >/dev/null
jq -e --arg b "$base" '[.units|to_entries[]|select(.value.action=="compiled")|.key]==[$b]' body/receipt.json >/dev/null

# Signature change affects only the left arm. Reject before modifying cold.
sed -i 's/a(int x)/a()/;s/x + 2/24/' base.atto
if build invalid cold "$old" >stdout 2>stderr; then exit 1; fi
grep -q call_arity stderr
test ! -s stdout
test ! -e invalid
expect cold 42
node "$fixture/verify.mjs" cold
sed -i 's/m.a(x)/m.a()/' left.atto
build fixed cold "$old" >/dev/null
expect fixed 44
node "$fixture/verify.mjs" fixed
impact --from-graph history.db "$id" fixed/receipt.json >impact.json
jq -e --arg b "$base" --arg l "$left" '
    .recheck==([$b,$l]|sort) and .recompile==.recheck and .relink' impact.json >/dev/null
jq -e --slurpfile plan impact.json '
    ([.units|to_entries[]|select(.value.action=="compiled")|.key]|sort)==$plan[0].recompile' fixed/receipt.json >/dev/null
build clean >/dev/null
expect clean 44
for obj in fixed/*.o; do cmp "$obj" "clean/${obj##*/}"; done
cmp fixed/program clean/program
echo 'PASS 5 units, warm 0, body 1, signature 2, stale source rejected, clean link identical'
