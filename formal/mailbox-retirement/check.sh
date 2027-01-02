#!/bin/sh
set -eu
cd "$(dirname "$0")"
out=$(mktemp)
trap 'rm -f "$out"' EXIT
timeout 30 z3 mailbox.smt2 > "$out" || { cat "$out" >&2; exit 1; }
diff -u - "$out" <<'EXPECTED'
initial
unsat
admit
unsat
service-induction-and-rank
unsat
quiescent-conservation
unsat
witness-park-with-reservation
sat
witness-cancel-with-queue
sat
mutation-lost-notification
sat
mutation-stale-park
sat
mutation-overbook
sat
mutation-early-refund
sat
mutation-double-settlement
sat
mutation-double-refund
sat
EXPECTED
cat "$out"
