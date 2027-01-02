#!/usr/bin/env bash
# Linux, with a compiler and matching checkout built from the same pinned tree.
set -euo pipefail
cpp="$(realpath "$1")/src/main/cpp"
compiler="$(realpath "$2")"
clang="$3"
here="$(cd "$(dirname "$0")" && pwd)"
source="$here/../contracts/v1/actor-isolation/actor-isolation-v1.ores"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
node --test "$here/../tests/actor-isolation-evidence-v1.test.mjs"
"$compiler" "$source" > "$tmp/guest.ll"
grep -q 'define .*@oreslang_actor_IsolationCounter_on_message(' "$tmp/guest.ll"
sed 's/state { let int total = 0; }/let int total = 0;/' "$source" > "$tmp/invalid.atto"
if "$compiler" "$tmp/invalid.atto" > "$tmp/denied.ll" 2> "$tmp/diagnostic"; then
    echo "plain actor field accepted" >&2
    exit 1
else
    [[ $? == 1 ]]
fi
[[ ! -s "$tmp/denied.ll" ]]
grep -q 'E_ACTOR_FIELD' "$tmp/diagnostic"
# Use the same valid actor and send. Only the payload changes.
for field in left.total left.state.total; do
    sed "s/right.send(17);/right.send($field);/" "$source" > "$tmp/foreign.atto"
    if "$compiler" "$tmp/foreign.atto" > "$tmp/foreign.ll" 2> "$tmp/foreign.err"; then
        echo "foreign actor state accepted" >&2
        exit 1
    else
        [[ $? == 1 ]]
    fi
    [[ ! -s "$tmp/foreign.ll" ]]
    cat "$tmp/foreign.err"
    grep -Fq 'E_STATE_ACCESS' "$tmp/foreign.err"
done
"$clang" -O1 -fsanitize=address,undefined -fno-sanitize-recover=all -pthread \
    -std=c11 -DORESLANG_SOURCE_ACTOR_TESTING -I "$cpp" -Wl,--wrap=main -fno-builtin-calloc -fno-builtin-free -Wl,--wrap=calloc,--wrap=free,--wrap=ores_actor_i64_heap_open \
    "$tmp/guest.ll" "$here/isolation-llvm.c" \
    "$cpp"/oreslang/runtime/{ActorOwnedI64Heap,NativeActorScheduler,NativeOresVM,NativeActorFuture,SourceActorBootstrap,NativeActorLogicalFramesV1,NativeExecutionContextStore,NativeContinuationStore,NativeAwaitTraceBridge,NativeLogicalTrace}.c \
    -o "$tmp/guest"
timeout 45 "$tmp/guest" | grep -Fx 'ISOLATION_COUNTER_OK retired=5 peer=43 replacement=7 stale_rejected=2 blocked=1 scrubbed=1'
