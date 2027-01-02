#!/usr/bin/env bash
# Run from the conformance repository. The compiler identity comes from the
# calling workflow, never from the program output being checked.
set -euo pipefail
[[ $# == 5 ]] || { echo 'usage: check-report.sh BACKEND COMMIT TREE PROFILE REPORT' >&2; exit 64; }
backend=$1
revision=$2
tree=$3
profile=$4
report=$5
[[ $revision =~ ^[0-9a-f]{40}$ && $tree =~ ^[0-9a-f]{40}$ ]]
case "$profile" in
    v3) count=200 ;;
    escapes) count=9 ;;
    *) exit 64 ;;
esac
case "$backend" in
    java|graal|net|rs|llvm|cranelift) ;;
    *) exit 64 ;;
esac
contract="contracts/call-site-ownership-$profile.json"
blob=$(git rev-parse "HEAD:$contract")
test "$blob" = "$(git hash-object --no-filters "$contract")"

# The compiler is a nested checkout. Look up guest identities exclusively
# in the pinned conformance tree, even if a build wrote to the worktree.
git ls-tree -r HEAD -- fixtures/call-site-ownership-*/ |
    jq -Rn 'reduce inputs as $line ({}; ($line | split("\t")) as $row |
        .[$row[1]] = ($row[0] | split(" ")[2]))' |
    jq -e -s --arg backend "$backend" --arg revision "$revision" --arg tree "$tree" \
        --arg blob "$blob" --argjson count "$count" --slurpfile spec "$contract" \
        --slurpfile reports "$report" '
        .[0] as $sources | $spec[0].required_cases as $cases |
        ($reports | length) == 1 and
        ($reports[0] |
        .backend == $backend and .failures == 0 and .contract_blob == $blob and
        (if $backend == "java" or $backend == "graal" then
            .compiler_commit == $revision and .compiler_tree == $tree and
            .entry == (if $backend == "java" then "dev.oreslang.compiler.StaticNominalAotCli"
                       else "dev.oreslang.launcher.OresMain" end)
         else
            .compiler == {commit:$revision, tree:$tree} and
            .runtime_source == (if $backend == "cranelift" then
               {commit:"a1d5eca267b0afbccda186815b5e03d2f16c7f65",tree:"0a3b6b47ce8833e7645dba13210ab042395782c0"}
              else .compiler end)
         end) and
        (.results | length) == $count and (.results | keys) == ($cases | map(.id) | sort) and
        (.results as $results | all($cases[];
           $sources[.path] != null and $results[.id].source_blob == $sources[.path] and
           $results[.id].matched == true)))'
