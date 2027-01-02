#!/bin/sh
# Distinguish the contextual stop! operation from an ordinary stop binding.
set -eu
test "$#" = 1
root=$(CDPATH='' cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export ATTO_WORKERS_MAX_CHILDREN=1
sed 's/val worker /val stop /;s/worker[.]/stop./g;s/stop! worker/stop! stop/' "$root/counter.atto" >"$tmp/named.atto"
grep -F 'stop! stop;' "$tmp/named.atto" >/dev/null
timeout 90 "$1" "$tmp/named.atto" >"$tmp/out" 2>"$tmp/events" || { cat "$tmp/events" >&2; exit 1; }
printf 742 | cmp - "$tmp/out"
printf 'ready Serial\nsent\noutput\nsent\noutput\ndone\n' | cmp - "$tmp/events"
for bad in 'stop worker' 'stop!worker' 'stop ! worker' 'stop! other' 'stop!! worker'; do
    sed "s/stop! worker/$bad/" "$root/counter.atto" >"$tmp/bad.atto"
    rc=0
    timeout 90 "$1" "$tmp/bad.atto" >"$tmp/out" 2>"$tmp/events" || rc=$?
    if test "$rc" != 1 || test -s "$tmp/out" || test ! -s "$tmp/events" ||
       grep -Eq '^(ready |sent$|output$|done$)' "$tmp/events"; then
        echo "unexpected result for $bad (exit $rc)" >&2
        cat "$tmp/events" >&2
        exit 1
    fi
done
echo 'PASS stop binding and five invalid terminations'
