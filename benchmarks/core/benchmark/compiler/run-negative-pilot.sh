#!/usr/bin/env bash
# Trusted local launchers only; observes rejection, not authenticated provenance.
# bash run-negative-pilot.sh constrained|smoke NEW_DIR RUST_ATTOC LLVM_ATTO
set -euo pipefail
export LC_ALL=C
[[ $# == 4 ]] || exit 2
mode=$1; root=$2; rust=$3; llvm=$4
[[ $mode == constrained || $mode == smoke ]] || exit 2
for program in "$rust" "$llvm"; do
  [[ $program == /* && -f $program && -x $program ]] || exit 2
done
measure=$(cd -- "$(dirname -- "$0")" && pwd)/measure-command.sh
mkdir -- "$root"
root=$(cd -- "$root" && pwd)
printf 'pub fnc main(): int { return missing_symbol; }\n' > "$root/unbound.atto"
sha256sum -- "$root/unbound.atto" "$rust" "$llvm" > "$root/input-digests.txt"
reject() {
  local name=$1 compiler=$2 artifact=$3 status=0
  bash "$measure" "$mode" "$root/$name" 60 "$compiler" "$root/unbound.atto" -o "$artifact" || status=$?
  # Nonzero exit alone is not rejection: require the documented code and
  # ordinary failure status, with no output artifact, including dangling links.
  [[ $status == 1 && -f $root/$name/context.tsv && -f $root/$name/time.tsv ]] || return 1
  grep -Fxq $'exit_status\t1' "$root/$name/context.tsv" || return 1
  [[ ! -e $artifact && ! -L $artifact ]] || return 1
  grep -Eq '(^|[^[:alnum:]_])E_UNBOUND([^[:alnum:]_]|$)' "$root/$name/stderr" || return 1
}
reject rust "$rust" "$root/rejected.wasm"
reject llvm "$llvm" "$root/rejected.exe"
printf 'case\tunbound_identifier\nrust\tobserved_rejection\nllvm\tobserved_rejection\njava\tnot_executed\nprovenance\tlocal_unverified_launchers\nparity\tnot_verified\n' > "$root/negative-observation.tsv"
