#!/usr/bin/env bash
set -euo pipefail
export LC_ALL=C
root=$(cd "$(dirname "$0")" && pwd)
command -v rustc >/dev/null || { echo 'NOT_EXECUTED: rustc unavailable' >&2; exit 2; }
command -v timeout >/dev/null || { echo 'NOT_EXECUTED: timeout unavailable' >&2; exit 2; }
tmp=$(mktemp -d); trap 'rm -rf -- "$tmp"' EXIT
cp "$root/evaluator/tests.rs" "$tmp/tests.rs"
cp "$root/reference/candidate.rs" "$tmp/reference.rs"
cp "$tmp/reference.rs" "$tmp/candidate.rs"
rustc --version
for profile in debug optimized; do
  flags=(-C overflow-checks=yes)
  if [[ "$profile" == optimized ]]; then flags+=(-O); fi
  cp "$tmp/reference.rs" "$tmp/candidate.rs"
  rustc --edition=2021 --test "${flags[@]}" "$tmp/tests.rs" -o "$tmp/test"
  timeout 60s "$tmp/test" --test-threads=1 | tee "$tmp/output"
  grep -Eq '^test result: ok\. 7 passed; 0 failed; 0 ignored;' "$tmp/output"
  for spec in wrapping:arithmetic ignored_handler:error_paths_exhaustive forward_dependency:invalidation_exhaustive; do
    mutant=${spec%:*}; group=${spec#*:}
    cp "$root/controls/$mutant.rs" "$tmp/candidate.rs"
    rustc --edition=2021 --test "${flags[@]}" "$tmp/tests.rs" -o "$tmp/test"
    status=0
    timeout 60s "$tmp/test" --exact "$group" --test-threads=1 > "$tmp/output" 2>&1 || status=$?
    if [[ "$status" == 101 ]] && grep -Fxq "test $group ... FAILED" "$tmp/output" &&
      grep -Eq '^test result: FAILED\. 0 passed; 1 failed; 0 ignored;' "$tmp/output" &&
      grep -Fq 'assertion `left == right` failed' "$tmp/output"; then
      echo "KILLED $profile $mutant ($group)"
    else
      cat "$tmp/output"; echo "CONTROL FAILED: $profile/$mutant (exit $status)" >&2; exit 1
    fi
  done
  echo "VALIDATED $profile: seven groups, 3/3 semantic negative controls"
done
