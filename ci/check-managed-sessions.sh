#!/usr/bin/env bash
# Run in CI with a fresh compiler checkout. Requires Node 22+, Maven and JDK 25.
set -euo pipefail
cd "$(dirname "$0")/.."
case "$1" in
  java|graal) backend=$1 ;;
  *) echo 'expected java or graal' >&2; exit 2 ;;
esac
checkout=$(cd "$2" && pwd)
expected=$3
[[ "$expected" =~ ^[a-f0-9]{40}$ ]]
test "$(git -C "$checkout" rev-parse HEAD)" = "$expected"
test -z "$(git -C "$checkout" status --porcelain --untracked-files=normal)"
git -C "$checkout" log -1 --format='SOURCE %H %T'
(
  cd "$checkout"
  mvn -B -ntp clean test -Dtest=ProtocolActorGuestTest,ActorProtocolTypestateV1Test,ActorProtocolAffineCfgV1Test,ActorProtocolSourceCfgV1Test,ActorProtocolNominalResolverV1Test,ProgramActorRestartTest,EqualityFlowTest,StrictI64ArithmeticProofTest \
    dependency:build-classpath -Dmdep.outputFile="$PWD/target/session-classpath"
)
cp="$checkout/target/classes:$(cat "$checkout/target/session-classpath")"
node bin/check-file-session.mjs "$backend/preflight" "$cp"
node bin/check-protocol-actors.mjs "$backend/frontend" "$checkout"
if [ "$backend" = graal ]; then
  node bin/check-protocol-actors.mjs graal/truffle "$checkout"
fi
node bin/verify-verified-core-strict-i64.mjs "$backend" "$checkout" guards
