#!/usr/bin/env bash
set -euo pipefail
jar="${1:?pass the path of tla2tools.jar}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
for pair in safe:PASS unfenced:Fenced early:Ready forget:Once discard:SafeRetirement; do
  mode=${pair%:*}
  expected=${pair#*:}
  cat >"$tmp/$mode.cfg" <<CFG
CONSTANTS Mode = "$mode"
          Owners = 3
SPECIFICATION Spec
CHECK_DEADLOCK FALSE
INVARIANTS Fenced Ready Once Receipt SafeRetirement
CFG
  if [[ $mode == safe ]]; then echo "PROPERTY Progress" >>"$tmp/$mode.cfg"; fi
  status=0
  java -XX:+UseParallelGC -Xmx512m -cp "$jar" tlc2.TLC -workers 1 -metadir "$tmp/$mode" \
    -config "$tmp/$mode.cfg" Handoff.tla >"$tmp/$mode.log" 2>&1 || status=$?
  if [[ $mode == safe ]]; then
    if [[ $status != 0 ]] || ! grep -q 'No error has been found' "$tmp/$mode.log"; then
      cat "$tmp/$mode.log"; exit 1
    fi
    grep 'distinct states' "$tmp/$mode.log" | tail -1
  elif [[ $status == 0 ]] || ! grep -Fq "Invariant $expected is violated" "$tmp/$mode.log"; then
    cat "$tmp/$mode.log"; exit 1
  fi
  echo "$mode verified $expected"
done
