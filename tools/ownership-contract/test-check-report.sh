#!/usr/bin/env bash
set -euo pipefail
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
for backend in java graal net llvm cranelift rs; do
    for profile in v3 escapes; do
        file="evidence/ownership-$profile/$backend.json"
        revision=$(jq -r '.compiler_commit // .compiler.commit' "$file")
        tree=$(jq -r '.compiler_tree // .compiler.tree' "$file")
        check=(bash tools/ownership-contract/check-report.sh "$backend" "$revision" "$tree" "$profile")
        "${check[@]}" "$file" >/dev/null
        for edit in '.failures=1' '.contract_blob="wrong"' '.results |= del(.[keys[0]])' \
            '.results[].matched=false' '.results[].source_blob="wrong"' \
            'if .compiler then .compiler.commit="wrong" else .compiler_commit="wrong" end' \
            'if .runtime_source then .runtime_source.tree="wrong" else .entry="wrong" end'; do
            jq "$edit" "$file" > "$temp/altered.json"
            if "${check[@]}" "$temp/altered.json" >/dev/null; then
                echo "Accepted invalid $backend $profile report after $edit" >&2
                exit 1
            fi
        done
        echo "Verified $backend $profile report and rejected all altered inputs"
    done
done
