#!/bin/sh
set -eu
test "$#" = 1
dir=$(CDPATH='' cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
src=$dir/meter.atto
# A change to the 32nd report must affect that reply and all 32 successors.
for mode in baseline pulse; do
    file=$src
    if [ "$mode" = pulse ]; then
        awk '/meter.send\(/ && ++n==32 {sub(/send\([0-9]+\)/,"send(99)")} {print}' "$src" >"$work/pulse.atto"
        file=$work/pulse.atto
    fi
    awk -v mode="$mode" 'BEGIN {
        value=1000
        for (i=0; i<64; ++i) {
            delta=(i%8 ? (17*i+3*i*i)%79 : 0)
            if (mode=="pulse" && i==31) delta=99
            value+=delta
            printf "%04d",value
        }
    }' > "$work/expected"
    timeout 140 "$1" "$file" >"$work/out" 2>"$work/log" || { tail -30 "$work/log" >&2; exit 1; }
    cmp "$work/expected" "$work/out"
    # Full byte equality independently checks each four-digit prefix, even repeats.
    printf '%s %s %s %s\n' "$mode" "$(sha256sum "$file" | cut -d' ' -f1)" "$(sha256sum "$work/out" | cut -d' ' -f1)" "$(tail -c 4 "$work/out")"
done
