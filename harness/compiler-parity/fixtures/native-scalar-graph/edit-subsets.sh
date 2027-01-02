#!/usr/bin/env bash
# Exhaust all subsets of five specific body edits relative to one trusted build.
set -euo pipefail
fixture=$(realpath "$(dirname "$0")")
compiler=$(realpath "$1")
index=$(realpath "$2")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
cp "$fixture/plan.toml" "$fixture"/*.atto .
cold=$("$compiler" --build-scalar plan.toml baseline)
ids=(zed:@acme.math.base:common.math zed:@acme.compute.arms:sides.left
     zed:@acme.compute.arms:sides.right zed:@acme.compute.root:both app)
sources=(base left right root app)
# Each edit increases one returned value by 1. Each path contributes once.
changes=('s/x + 1/x + 2/' 's/helper(21)/helper(21) + 1/' 's/math.b(10)/math.b(10) + 1/'
         's/r.value()/r.value() + 1/' 's/both.result()/both.result() + 1/')
for ((mask=0;mask<32;++mask)); do
    cp "$fixture"/*.atto .
    changed=()
    for ((bit=0;bit<5;++bit)); do
        if ((mask & (1<<bit))); then
            sed -i "${changes[bit]}" "${sources[bit]}.atto"
            changed+=("${ids[bit]}")
        fi
    done
    inc="incremental-$mask"
    clean="clean-$mask"
    "$compiler" --build-scalar plan.toml "$inc" baseline "$cold" >/dev/null
    "$compiler" --build-scalar plan.toml "$clean" >/dev/null
    for dir in "$inc" "$clean"; do
        result=0
        "$dir/program" || result=$?
        test "$result" = "$((42+${#changed[@]}))"
    done
    # Compare all facts other than the record of which path produced a unit.
    for dir in "$inc" "$clean"; do
        jq -Sc 'del(.units[].action)' "$dir/receipt.json" >"$dir/facts"
    done
    cmp "$inc/facts" "$clean/facts"
    cmp "$inc/program" "$clean/program"
    for file in "$clean"/*.o; do cmp "$file" "$inc/${file##*/}"; done
    "$index" scalar-impact --graph baseline/receipt.json "$inc/receipt.json" >impact.json
    jq -e --slurpfile plan impact.json --args '
        (.units|length)==5 and
        ([.units|to_entries[]|select(.value.action=="compiled")|.key]|sort)==($ARGS.positional|sort)
        and $plan[0].recompile==($ARGS.positional|sort)
        and $plan[0].recheck==$plan[0].recompile
        and $plan[0].relink==(($ARGS.positional|length)>0)
    ' "${changed[@]}" <"$inc/receipt.json" >/dev/null
done
test "$cold" = "$(sha256sum baseline/receipt.json | cut -d' ' -f1)"
echo 'PASS 32 edit subsets, 64 program executions, 160 object comparisons'
