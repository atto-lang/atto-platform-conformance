#!/usr/bin/env bash
# Replaces the worker of a running reverse proxy while 64 clients load it, and fails if any request fails.
#   upgrade-atto.sh llvm|cranelift|net|java|graal COMPILER_CHECKOUT GUESTS OUT
# Run build-atto.sh with the same arguments first. Needs atto-deploy in ATTO_DEPLOY, except for llvm and cranelift.
# Cranelift also needs LLVM_CHECKOUT. .NET runs on its JIT, because a NativeAOT program cannot load code.
set -euo pipefail
[[ $# == 4 ]] || { sed -n '2,6p' "$0" >&2; exit 2; }
backend="$1"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
compiler="$(cd "$2" && pwd -P)"
guest="$(cd "$3" && pwd -P)/reverse/src/data_plane.atto"
out="$(cd "$4" && pwd -P)"
lab="${PROXY_LAB:-$here/target/release/proxy-lab}"
work="$out/upgrade"
mkdir -p "$work/next"
# A Unix socket path must be short, and its folder private.
private="$(mktemp -d /tmp/atto-up.XXXXXX)"
trap 'rm -rf -- "$private"' EXIT
socket="$private/ctl"
next="$work/next/data_plane_next.atto"
sed 's/"X-Proxy-Version", "1"/"X-Proxy-Version", "2"/' "$guest" >"$next"
! cmp -s "$guest" "$next" || { echo 'the guest sends no X-Proxy-Version 1' >&2; exit 1; }
sha() { shasum -a 256 "$1" | cut -d' ' -f1; }
grants=(--allow-net-listen=127.0.0.1:18180 --allow-net-connect=127.0.0.1:18181 --allow-net-connect=127.0.0.1:18182)
warm=2

# Stages the new version, sends it all the traffic and makes it the only version.
deploy_swap() {
  cat >"$private/swap.sh" <<S
set -e
change() { "${ATTO_DEPLOY:?}" "\$@" --socket "$socket" --cohort ReverseWorker; }
change stage --image "$1" --sha256 $(sha "$1")
change traffic --percent 100
for attempt in 1 2 3 4 5 6 7 8 9 10; do change promote && exit 0; sleep 0.3; done
exit 1
S
}

case "$backend" in
  llvm | cranelift)
    llvm="$compiler"
    [[ "$backend" == llvm ]] || llvm="$(cd "${LLVM_CHECKOUT:?}" && pwd -P)"
    object() {
      if [[ "$backend" == llvm ]]; then
        "$compiler/nominal-compiler/target/release/atto-llvm" --emit-nominal-llvm-v1 "$1" -o "$2.ll"
        clang -O2 -fPIC -x ir -c "$2.ll" -o "$2.o"
      else "$compiler/target/release/orescranelift" emit-hosted-nominal-object-v1 "$1" >"$2.o"; fi
    }
    object "$guest" "$work/v1"
    object "$next" "$work/v2"
    ATTO_ACTOR_UPGRADE=1 bash "$llvm/scripts/build-native-source-http.sh" "$work/v1.o" "$work/server"
    bash "$llvm/scripts/build-actor-image.sh" "$work/v2.o" "$work/v2.image"
    "${CXX:-clang++}" -std=c++17 -O2 "$llvm/examples/native-http/upgrade_host.cpp" -o "$work/upgrade-host"
    cat >"$private/swap.sh" <<S
set -e
"$work/upgrade-host" --send "$socket" "load $(sha "$work/v2.image") $work/v2.image" "rollout 1 2 10000 0 0 ReverseWorker"
sleep 2
"$work/upgrade-host" --send "$socket" "progress ReverseWorker"
S
    command=("$work/upgrade-host" "$socket" "$work/server/native-http-server" 0 256 4 "${grants[@]}") ;;
  java)
    java --enable-native-access=ALL-UNNAMED -cp "$out/classes:$out/lib/*" dev.oreslang.compiler.ActorImageCli "$next" ReverseWorker "$work/v2.image"
    deploy_swap "$work/v2.image"
    warm=10
    # The start script of the build, with one more argument.
    read -ra command <<<"$(sed -n 's/^exec //p' "$out/reverse" | tr -d "'") --actor-control-socket=$socket" ;;
  graal)
    deploy_swap "$next"
    warm=10
    read -ra command <<<"$(sed -n 's/^exec //p' "$out/reverse" | tr -d "'" | sed "s#--allow-net=#--actor-control-socket=$socket --allow-net=#")" ;;
  net)
    PROXY_LAB="$lab" PROXY_GUEST="$guest" SECONDS_OF_LOAD="${SECS:-14}" bash "$compiler/ci/test-proxy-hot-upgrade.sh" "$work/net"
    exit ;;
  *) echo "unknown backend $backend" >&2; exit 2 ;;
esac
for size in 1024 65536; do
  echo "== $backend, $size bytes"
  "$lab" load --with-origin --proxy 127.0.0.1:18180 --target "/a/bytes/$size" --size "$size" --clients 64 \
    --warm "$warm" --secs "${SECS:-14}" --halfway "bash $private/swap.sh" -- "${command[@]}"
done
