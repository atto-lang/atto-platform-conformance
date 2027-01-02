#!/usr/bin/env bash
# Distinct packages across independent ten-library native applications.
# Measures compiler + link times, including process startup, not source creation.
set -euo pipefail
compiler=$(realpath "$1")
index=$(realpath "$2")
count=${3:-1000}
case "$count" in 10|100|500|1000) ;; *) echo 'expected 10, 100, 500 or 1000 packages' >&2; exit 2 ;; esac
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
cold=0
incremental=0
printf 'packages,applications,cold_ms,incremental_ms,recompiled_libraries,reused_libraries,reused_applications\n'
for ((group=1; group<=count/10; ++group)); do
    mkdir "run$group"
    cd "run$group"
    printf 'version = 1\nentry = "app.atto"\n' >plan.toml
    expr=0
    for ((n=0;n<10;++n)); do
        id="pkg${group}_$n"
        printf '[[library]]\npackage = "@scale.native.%s"\nsource = "%s.atto"\n' "$id" "$id" >>plan.toml
        printf 'define module math { pub fnc number(): int { return %d; } }\n' "$n" >"$id.atto"
        echo "import module math as m$n from pkg '@scale.native.$id';" >>app.atto
        expr="$expr+m$n.number()"
    done
    echo "pub fnc main(): int { return $expr; }" >>app.atto
    start=$(date +%s%3N)
    prior=$("$compiler" --build-scalar plan.toml cold)
    cold=$((cold+$(date +%s%3N)-start))
    result=0
    ./cold/program || result=$?
    test "$result" = 45
    sed -i 's/return 9;/return 10;/' "$id.atto"
    start=$(date +%s%3N)
    "$compiler" --build-scalar plan.toml edit cold "$prior" >/dev/null
    incremental=$((incremental+$(date +%s%3N)-start))
    result=0
    ./edit/program || result=$?
    test "$result" = 46
    "$index" scalar-impact --graph cold/receipt.json edit/receipt.json >impact.json
    jq -e --arg changed "zed:@scale.native.$id:math" --slurpfile plan impact.json '
        (.units|length)==11 and .units.app.action=="reused" and
        ([.units|to_entries[]|select(.value.action=="compiled")|.key]==[$changed]) and
        ([.units[]|select(.action=="reused")]|length)==10 and
        $plan[0].recompile==[$changed] and $plan[0].relink' edit/receipt.json >/dev/null
    if ((group==count/10 || group==10 || group==50)); then
        echo "$((group*10)),$group,$cold,$incremental,$group,$((group*9)),$group"
    fi
    cd ..
done
