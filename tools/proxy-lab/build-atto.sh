#!/usr/bin/env bash
# Builds the three Atto proxies with one compiler.
#   build-atto.sh llvm|cranelift|net|java|graal COMPILER_CHECKOUT GUESTS OUT
# GUESTS holds checkouts of the proxy repositories named reverse, forward and pingora.
# OUT gets one start script for each. Its first argument is the number of carriers; the JVM backends ignore it.
# The Cranelift backend links the LLVM runtime, so it also needs LLVM_CHECKOUT.
set -euo pipefail
[[ $# == 4 ]] || { sed -n '2,7p' "$0" >&2; exit 2; }
backend="$1"
compiler="$(cd "$2" && pwd -P)"
guests="$(cd "$3" && pwd -P)"
mkdir -p "$4"
out="$(cd "$4" && pwd -P)"

kinds=(reverse forward pingora)
entry() { case "$1" in pingora) echo "$guests/pingora/guest/v1/main.atto" ;; *) echo "$guests/$1/src/data_plane.atto" ;; esac; }
port() { case "$1" in reverse) echo 18180 ;; forward) echo 18190 ;; pingora) echo 18185 ;; esac; }
origins() { case "$1" in reverse) echo 18181 18182 ;; forward) echo 18181 18183 ;; pingora) echo 18181 18182 18184 ;; esac; }
grants() {
  printf -- '--allow-net-listen=127.0.0.1:%s' "$(port "$1")"
  for p in $(origins "$1"); do printf -- ' --allow-net-connect=127.0.0.1:%s' "$p"; done
}
# exec matters: the caller stops the proxy by its process id.
start() { printf '#!/usr/bin/env bash\nexec %s\n' "$2" >"$out/$1"; chmod +x "$out/$1"; }

case "$backend" in
  llvm)
    (cd "$compiler" && cargo build --release --locked --manifest-path nominal-compiler/Cargo.toml --bin atto-llvm)
    export ATTO_LLVM_COMPILER_ROOT="$compiler" ATTO_LLVM_SOURCE_RUNTIME="$compiler"
    export ATTO_LLVM_NOMINAL_COMPILER="$compiler/nominal-compiler/target/release/atto-llvm"
    for kind in "${kinds[@]}"; do
      export ATTO_LLVM_NOMINAL_CACHE="$out/cache-$kind"
      mkdir -p "$ATTO_LLVM_NOMINAL_CACHE"
      built="$(python3 -B "$compiler/scripts/replay-native-nominal-source.py" --platform=server --build-only "$(entry "$kind")" | tail -n 1)"
      cp "$built" "$out/$kind.bin"
      start "$kind" "$out/$kind.bin 0 256 \"\${1:-4}\" $(grants "$kind")"
    done ;;
  cranelift)
    (cd "$compiler" && cargo build --release --locked --bin orescranelift)
    for kind in "${kinds[@]}"; do
      "$compiler/target/release/orescranelift" emit-hosted-nominal-object-v1 "$(entry "$kind")" >"$out/$kind.o"
      bash "${LLVM_CHECKOUT:?}/scripts/build-native-source-http.sh" "$out/$kind.o" "$out/link-$kind"
      cp "$out/link-$kind/native-http-server" "$out/$kind.bin"
      start "$kind" "$out/$kind.bin 0 256 \"\${1:-4}\" $(grants "$kind")"
    done ;;
  net)
    case "$(uname -s)-$(uname -m)" in Linux-x86_64) rid=linux-x64 ;; Linux-aarch64) rid=linux-arm64 ;; Darwin-arm64) rid=osx-arm64 ;; *) echo 'unknown machine' >&2; exit 2 ;; esac
    for kind in "${kinds[@]}"; do
      (cd "$compiler" && python3 -B verification/build-native-source.py "$rid" "$(entry "$kind")" --root "$(dirname "$(entry "$kind")")" --out "$out/net-$kind")
      start "$kind" "env ATTO_ROOT_CARRIERS=\"\${1:-4}\" $out/net-$kind/AttoGuest $(grants "$kind")"
    done ;;
  java | graal)
    (cd "$compiler" && mvn -B -ntp -q -Dmaven.test.skip=true process-classes dependency:copy-dependencies -DincludeScope=runtime "-DoutputDirectory=$out/lib" && sh scripts/build-native-thread.sh)
    cp -R "$compiler/target/classes" "$out/classes"
    cp -R "$compiler/target/native" "$out/native"
    flags="--enable-native-access=ALL-UNNAMED -Djava.library.path=$out/native"
    for kind in "${kinds[@]}"; do
      if [[ "$backend" == java ]]; then
        main="$(java --enable-native-access=ALL-UNNAMED -cp "$out/classes:$out/lib/*" dev.oreslang.compiler.HttpRootAotCli "$(entry "$kind")" "$out/guest-$kind" | tail -n 1)"
        [[ "$main" =~ ^[A-Za-z_][A-Za-z0-9_.$]*$ ]] || { echo "no main class for $kind" >&2; exit 1; }
        start "$kind" "java $flags -cp '$out/guest-$kind:$out/classes:$out/lib/*' '$main' $(grants "$kind")"
      else
        net="127.0.0.1:$(port "$kind")"
        for p in $(origins "$kind"); do net+=",127.0.0.1:$p"; done
        start "$kind" "java $flags -cp '$out/classes:$out/lib/*' dev.oreslang.launcher.OresMain --allow-net=$net $(entry "$kind")"
      fi
    done ;;
  *) echo "unknown backend $backend" >&2; exit 2 ;;
esac
