#!/usr/bin/env bash
# Host-only adapter tests. These stand-ins are deliberately NOT Atto compilers.
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
w=$(mktemp -d)
trap 'rm -rf -- "$w"' EXIT
for mode in good bad-code success artifact symlink wrong-exit; do
  case "$mode" in
    good) cmd='echo E_UNBOUND: test >&2; exit 1';;
    bad-code) cmd='echo E_UNBOUNDED >&2; exit 1';;
    success) cmd='echo E_UNBOUND >&2; exit 0';;
    artifact) cmd='touch "$3"; echo E_UNBOUND >&2; exit 1';;
    symlink) cmd='ln -s /nonexistent "$3"; echo E_UNBOUND >&2; exit 1';;
    wrong-exit) cmd='echo E_UNBOUND >&2; exit 124';;
  esac
  printf '#!/bin/bash\n%s\n' "$cmd" > "$w/$mode"
  chmod +x "$w/$mode"
  status=0
  bash "$here/run-negative-pilot.sh" smoke "$w/result-$mode" "$w/$mode" "$w/good" || status=$?
  if [[ $mode == good ]]; then
    [[ $status == 0 && -f $w/result-$mode/negative-observation.tsv ]]
    grep -Fxq $'parity\tnot_verified' "$w/result-$mode/negative-observation.tsv"
  else
    [[ $status != 0 && ! -e $w/result-$mode/negative-observation.tsv ]]
  fi
  echo "PASS host-only $mode"
done
