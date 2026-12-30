#!/usr/bin/env bash
# Run once for each compiler. The first argument chooses diagnostic families.
set -euo pipefail
backend=${1:?backend}
shift
(( $# > 0 )) || exit 64
here="$(cd "$(dirname "$0")" && pwd -P)"
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
deadline="$(command -v timeout || command -v gtimeout)"
driver=("$@")
case "$backend" in
    java|net|cranelift|llvm) ;;
    *) exit 64 ;;
esac

check_guest() {
    local file=$1 expected=$2 before actual=0
    shift 2
    before=$(git hash-object --no-filters "$file")
    "$deadline" 180 "${driver[@]}" "$@" --check "$file"
    test "$(git hash-object --no-filters "$file")" = "$before"
    "$deadline" 240 "${driver[@]}" "$@" "$file" || actual=$?
    test "$(git hash-object --no-filters "$file")" = "$before"
    printf '%s %s blob=%s expected=%s exit=%s\n' "$backend" "$file" "$before" "$expected" "$actual"
    test "$actual" = "$expected"
}

reject_source() {
    local file=$1 diagnostic=$2 actual=0 before
    before=$(git hash-object --no-filters "$file")
    "$deadline" 180 "${driver[@]}" --check "$file" > "$scratch/stdout" 2> "$scratch/stderr" || actual=$?
    test "$(git hash-object --no-filters "$file")" = "$before"
    cat "$scratch/stderr" >&2
    test "$actual" = 1
    grep -Fq -- "$diagnostic" "$scratch/stderr"
    printf '%s %s blob=%s rejected=%s\n' "$backend" "$file" "$before" "$diagnostic"
}

for fixture in prefer left long conditional; do
    check_guest "$here/fixtures/$fixture.atto" 42
done
(
    cd "$here"
    python3 -B - "$backend" <<'PYTHON'
import sys
from cross_check import CONTRACT, named_diagnostic

for name in sorted(set(CONTRACT) - {"fail_deferred"}):
    print(name + "\t" + named_diagnostic(sys.argv[1], name))
PYTHON
) > "$scratch/named-errors"
test "$(wc -l < "$scratch/named-errors" | tr -d ' ')" = 11
while IFS=$'\t' read -r fixture diagnostic; do
    reject_source "$here/fixtures/$fixture.atto" "$diagnostic"
done < "$scratch/named-errors"
echo "NAMED_LIFETIME_FIXTURES_PASS backend=$backend valid=4 invalid=11"

if [[ -n ${DEMO_ROOT:-} ]]; then
    # Keep one committed example per application in the shared run.
    test "$(cut -f1 "$here/demos.tsv" | LC_ALL=C sort | paste -sd, -)" = "cli,graph,nats,pingora,spin"
    count=0
    while read -r name repo revision tree path expected; do
        checkout="$(cd "$DEMO_ROOT/$name" && pwd -P)"
        test "$(git -C "$checkout" rev-parse HEAD)" = "$revision"
        test "$(git -C "$checkout" rev-parse 'HEAD^{tree}')" = "$tree"
        test -z "$(git -C "$checkout" status --porcelain --untracked-files=all)"
        test "$(git -C "$checkout" rev-parse "HEAD:$path")" = "$(git hash-object --no-filters "$checkout/$path")"
        printf 'demo=%s commit=%s tree=%s\n' "$repo" "$revision" "$tree"
        if [[ "$backend" = java ]]; then
            check_guest "$checkout/$path" "$expected" --strict-atto-standalone </dev/null
        else
            check_guest "$checkout/$path" "$expected" </dev/null
        fi
        count=$((count + 1))
    done < "$here/demos.tsv"
    test "$count" = 5
    echo "NAMED_LIFETIME_DEMOS_PASS backend=$backend programs=$count"
fi
