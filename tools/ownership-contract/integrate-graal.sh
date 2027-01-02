#!/usr/bin/env bash
# Reproduce the local pre-merge integration without publishing a Graal fork.
# The JVM AOT width and emitter changes stay in the Java checkout.
set -euo pipefail
java_src="${1:?Java checkout containing the ownership PR stack}"
graal_src="${2:?clean, detached Graal checkout}"
base=9c7f699204f5f8fcf3ed6d62cecb30a313c48d8a
callbacks=559a16fb03b8f850e062f218fd58c11efdd31b53
ownership=938decd21c157f162283f290fffb5fb2379caea6
graal=eb276dc8dc44afeaa3dd87a07e48d53e9a50dd1e
expected=22ed2f0430eec46e48e06bd25583ba6c7bc641e6
test "$(git -C "$graal_src" rev-parse HEAD)" = "$graal"
test -z "$(git -C "$graal_src" status --porcelain --untracked-files=all)"
if git -C "$graal_src" symbolic-ref -q HEAD; then
    echo 'Use a disposable detached checkout for the Graal trial.' >&2
    exit 1
fi
dir=src/main/java/dev/oreslang
{
    git -C "$java_src" diff --no-ext-diff "$base" "$ownership" -- "$dir/ast/Ast.java" "$dir/nodes/OresEvalRootNode.java" "$dir/parser/Parser.java" "$dir/types/OwnershipChecker.java"
    git -C "$java_src" diff --no-ext-diff "$callbacks" "$ownership" -- "$dir/types/TypeChecker.java"
} | git -C "$graal_src" apply --index
test "$(git -C "$graal_src" write-tree)" = "$expected"
git -C "$graal_src" -c user.name="Ownership replay" -c user.email="replay@localhost" commit -qm "Local integration of shared changes from $ownership"
printf 'Graal base %s with Java changes through %s, tree %s\n' "$graal" "$ownership" "$expected"
