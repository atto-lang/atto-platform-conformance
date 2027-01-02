#!/usr/bin/env bash
# Build the production hybrid launcher with the component-matched CE toolchain.
# Run in source.graal. The experimental engine options apply only to this probe.
set -euo pipefail
root="${RUNNER_TEMP:?}"
guest="$(realpath "$1")"
source "$(dirname "$0")/maven.sh"
url=https://github.com/graalvm/graalvm-ce-builds/releases/download/graal-25.3.4.1/graalvm-community-jdk-25i3-25.0.4.1_linux-x64_bin.tar.gz
digest=b2bc38d0c4141426eb44d0eefa3cc172c96faf92727d703b61541699128b6fc7
curl -fsSL --retry 3 "$url" -o "$root/vm.tgz"
echo "$digest  $root/vm.tgz" | sha256sum --check -
export JAVA_HOME="$root/graalvm"
mkdir "$JAVA_HOME"
tar -xzf "$root/vm.tgz" --strip-components=1 -C "$JAVA_HOME"
export PATH="$JAVA_HOME/bin:$PATH"
native-image --version
bash scripts/verify-native-image-component-version.sh
maven -Pnative-hybrid -DskipTests -Dnative.image.optimization=-Ob package
bin=./target/ores-hybrid
"$bin" --build-info | tee "$root/build-info.json"
jq -e '.build_mode == "hybrid" and .default_execution_mode == "hybrid"' "$root/build-info.json"
"$bin" -Dores.compiledFunctions=off -Dores.scalarLoops=on \
  -Dpolyglot.engine.AllowExperimentalOptions=true -Dpolyglot.engine.CompileImmediately=true \
  -Dpolyglot.engine.BackgroundCompilation=false -Dpolyglot.engine.TraceCompilation=true \
  --mode=hybrid --platform=linux "$guest" > "$root/guest.out" 2> "$root/guest.trace" || {
    cat "$root/guest.trace" >&2
    exit 1
  }
printf '3000|8' | cmp - "$root/guest.out"
# Host compilation and Truffle startup alone cannot satisfy the gate.
for target in for step; do
  grep -E "^\[engine\] opt done .*id=[0-9]+ +$target +[|]Tier 2[|]" "$root/guest.trace"
done
