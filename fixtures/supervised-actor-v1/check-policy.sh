#!/bin/sh
# A serial counter occupies one child across all turns.
set -eu
test "$#" = 1
root=$(CDPATH='' cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
counter="$(dirname "$root")/supervised-counter-v1/counter.atto"
for invalid in '' 0 9 01 '+1' '-1' ' 1' '1 ' 1.0 '1x'; do
    for program in "$root/siblings.atto" "$counter"; do
        rc=0
        ATTO_WORKERS_MAX_CHILDREN="$invalid" timeout 90 "$1" "$program" >"$tmp/out" 2>"$tmp/events" || rc=$?
        if test "$rc" != 1; then cat "$tmp/events" >&2; exit 1; fi
        test ! -s "$tmp/out"
        printf 'E_SPAWN_POLICY\n' | cmp - "$tmp/events" || { cat "$tmp/events" >&2; exit 1; }
    done
done
ATTO_WORKERS_MAX_CHILDREN=1 timeout 90 "$1" "$counter" >"$tmp/out" 2>"$tmp/events"
printf 742 | cmp - "$tmp/out"
printf 'ready Serial\nsent\noutput\nsent\noutput\ndone\n' | cmp - "$tmp/events" || { cat "$tmp/events" >&2; exit 1; }
ATTO_WORKERS_MAX_CHILDREN=8 timeout 90 "$1" "$root/siblings.atto" >"$tmp/out" 2>"$tmp/events"
printf 42 | cmp - "$tmp/out"
printf 'ready Concurrent\nready Concurrent\nsent\nsent\noutput\ndone\ndone\n' | cmp - "$tmp/events" || { cat "$tmp/events" >&2; exit 1; }
echo 'PASS 20 invalid policy cases and both inclusive limits'
