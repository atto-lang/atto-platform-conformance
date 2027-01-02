#!/usr/bin/env bash
set -euo pipefail
test "$#" = 3
root=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
build_java() {
    local lane=$1 base
    base=$(cd "$2" && pwd)
    mvn -q -B -ntp -f "$base/pom.xml" dependency:build-classpath "-Dmdep.outputFile=$work/$lane.cp"
    mkdir "$work/$lane"
    javac -cp "$(cat "$work/$lane.cp")" -d "$work/$lane" \
        "$base"/src/main/java/dev/oreslang/runtime/{DurableActorStore,SharedDurableActorStore,SqliteDurableActorStore}.java \
        "$root/Writer.java"
    cat >"$work/$lane-store" <<'WRAPPER'
#!/bin/bash
lane=$(basename "$0" -store)
exec java --enable-native-access=ALL-UNNAMED -cp "$lane:$(cat "$lane.cp")" Writer "$@"
WRAPPER
    chmod +x "$work/$lane-store"
}
build_java java "$1"
build_java graal "$2"
cp "$root"/Writer.{cs,csproj} "$work"
dotnet publish "$work/Writer.csproj" -o "$work/out" -c Release -r linux-x64 \
    -p:NetRoot="$(cd "$3" && pwd)" -p:PublishAot=true -p:SelfContained=true
cd "$work"
ln -s out/Writer net-store
rustc --edition=2021 -Dwarnings "$root/supervisor.rs" -o supervisor
timeout --kill-after=10 120 ./supervisor
