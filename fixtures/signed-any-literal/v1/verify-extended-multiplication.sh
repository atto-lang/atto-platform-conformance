#!/usr/bin/env bash
# Reference proof only; no compiler execution or parity certification.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
printf '%s\n' \
  '35d9d754a5cc636098e9294e8dfcd9647d8549b36144c5e97051dacb3753a2b5  checked-i64-negative-power-of-two.smt2' \
  'dd845bb5cd9295feef5f8231176201c06445dbce7a801c391d940dcceee57a3e  checked-i64-mul-quotient-guard.smt2' \
  '3b4f90cc1cd976092b1b2b591d1396eef4772c44d7ce9be05b64a0e94417224b  checked-i64-magnitude.smt2' | sha256sum -c -
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
check() {
  local model=$1 expected=$2 result
  result=$(timeout 30 "${Z3:-z3}" -smt2 "$model" 2>"$work/stderr")
  test ! -s "$work/stderr"
  if [[ "$result" != "$expected" ]]; then
    printf 'Unexpected solver output for %s:\n%s\n' "$model" "$result" >&2
    return 1
  fi
}
check checked-i64-negative-power-of-two.smt2 $'unsat\nunsat\nunsat\nunsat\nsat\nsat\nsat'
check checked-i64-mul-quotient-guard.smt2 $'unsat\nunsat\nunsat\nunsat\nunsat\nsat\nsat\nsat\nsat'
check checked-i64-magnitude.smt2 
unsat\nunsat\nunsat\nunsat\nunsat\nsat\nsat\nsat'
printf '%s\n' 'HOST_REFERENCE_ONLY: 14 UNSAT, 10 SAT controls; Atto compiler NOT_EXECUTED.'
