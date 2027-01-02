#!/bin/sh
# Cross-runtime observable outputs. Keep check.sh's adapter event checks independent.
set -eu
test "$#" -eq 1 && test -x "$1" || { echo "usage: $0 ADAPTER" >&2; exit 2; }
adapter=$1
root=$(CDPATH='' cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
run() {
    source=$1
    want=$2
    digest=$(sha256sum < "$source")
    timeout -k 5 90 "$adapter" "$source" >"$tmp/out" 2>"$tmp/err" || {
        cat "$tmp/err" >&2
        exit 1
    }
    test "$digest" = "$(sha256sum < "$source")"
    printf '%s' "$want" | cmp - "$tmp/out"
    printf '%s %s %s\n' "${source##*/}" "${digest%% *}" "$want"
}
run "$root/ordinary.atto" 42
run "$root/serial.atto" 42
run "$root/siblings.atto" 42
sed 's/41/70/;s/+ 1/+ 13/' "$root/ordinary.atto" > "$tmp/add.atto"
run "$tmp/add.atto" 83
sed 's/define actor/define serial actor/;s/+ 7/+ 9/' "$root/siblings.atto" > "$tmp/chain.atto"
run "$tmp/chain.atto" 46
sed 's/first.send(28)/first.send(0)/;s/+ 7/+ 26/' "$root/siblings.atto" > "$tmp/zero.atto"
run "$tmp/zero.atto" 52
