#!/usr/bin/env bash
# Local trusted launchers only. No checkout, downloads, source export or publication.
# bash run-scalar-pilot.sh constrained|smoke NEW_DIR JAVA_LAUNCHER RUST_ATTOC LLVM_ATTO
set -euo pipefail
export LC_ALL=C
[[ $# == 5 ]] || exit 2
mode=$1; root=$2; java=$3; rust=$4; llvm=$5
[[ $mode == constrained || $mode == smoke ]] || exit 2
for program in "$java" "$rust" "$llvm"; do
  [[ $program == /* && -f $program && -x $program ]] || { echo 'all three compiler launchers required' >&2; exit 2; }
done
node=$(command -v node) || exit 2
[[ $node == /* ]] || exit 2
measure=$(cd -- "$(dirname -- "$0")" && pwd)/measure-command.sh
mkdir -- "$root"
root=$(cd -- "$root" && pwd)
printf 'pub fnc main(): int { return 6 * 7; }\n' > "$root/scalar.atto"
sha256sum -- "$root/scalar.atto" "$java" "$rust" "$llvm" > "$root/input-digests.txt"
# Java's source launcher combines compile and execute; do not compare this
# combined phase to the Rust and LLVM compile-only phases.
java_status=0
bash "$measure" "$mode" "$root/java-compile-run" 60 "$java" "$root/scalar.atto" || java_status=$?
[[ $java_status == 42 && -s $root/java-compile-run/context.tsv ]] || exit 1
[[ ! -s $root/java-compile-run/stdout && ! -s $root/java-compile-run/stderr ]] || exit 1
bash "$measure" "$mode" "$root/rust-compile" 60 "$rust" "$root/scalar.atto" -o "$root/scalar.wasm"
[[ -s $root/scalar.wasm ]] || exit 1
bash "$measure" "$mode" "$root/rust-guest" 15 "$node" -e '
const assert=require("node:assert/strict");
const fs=require("node:fs");
const module_=new WebAssembly.Module(fs.readFileSync(process.argv[1]));
assert.deepEqual(WebAssembly.Module.imports(module_),[]);
const guest=new WebAssembly.Instance(module_,{}).exports;
assert.equal(guest.main(),42n);
assert.equal(guest.panic_code.value,0);
' "$root/scalar.wasm"
bash "$measure" "$mode" "$root/llvm-compile" 60 "$llvm" "$root/scalar.atto" -o "$root/scalar.exe"
[[ -f $root/scalar.exe && -x $root/scalar.exe ]] || exit 1
readelf -h "$root/scalar.exe" > "$root/elf-header.txt"
llvm_status=0
bash "$measure" "$mode" "$root/llvm-guest" 15 "$root/scalar.exe" || llvm_status=$?
[[ $llvm_status == 42 && -s $root/llvm-guest/context.tsv ]] || exit 1
[[ ! -s $root/llvm-guest/stdout && ! -s $root/llvm-guest/stderr ]] || exit 1
sha256sum -- "$root/scalar.wasm" "$root/scalar.exe" > "$root/artifact-digests.txt"
printf 'observed_scalar_value\t42\ncoverage\tone_positive_case\nprovenance\tlocal_unverified_launchers\nperformance_claim\tnot_verified\n' > "$root/observation.tsv"
