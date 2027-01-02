#!/usr/bin/env bash
# Public, immutable compiler and application inputs. No credentials required.
set -euo pipefail
backend=${1:?backend}
here="$(cd "$(dirname "$0")" && pwd -P)"
phase=${2:-both}
case "$phase" in
    both) root="$(mktemp -d)" ;;
    collect|compare)
        # Compiler reports identify sources by path. Recreate the same location
        # on two independent runners and verify the bytes against the pins.
        root="${RUNNER_TEMP:?}/atto-lifetimes-$backend"
        [[ "$backend" =~ ^(java|llvm|net|cranelift)$ ]]
        mkdir "$root"
        ;;
    *) exit 64 ;;
esac
trap 'rm -rf "$root"' EXIT
export DEMO_ROOT="$root/demos" ATTO_ROOT_CARRIERS=1
mkdir -p "$DEMO_ROOT"
fetch_exact() {
    local repo=$1 revision=$2 tree=$3 dest=$4
    [[ "$repo" =~ ^(atto-lang|atto-poc)/[a-z0-9.-]+$ ]]
    [[ "$revision" =~ ^[a-f0-9]{40}$ && "$tree" =~ ^[a-f0-9]{40}$ ]]
    git init -q "$dest"
    git -C "$dest" remote add origin "https://github.com/$repo.git"
    git -C "$dest" fetch -q --depth=1 origin "$revision" </dev/null
    git -C "$dest" checkout -q --detach FETCH_HEAD
    test "$(git -C "$dest" rev-parse HEAD)" = "$revision"
    test "$(git -C "$dest" rev-parse 'HEAD^{tree}')" = "$tree"
    test -z "$(git -C "$dest" status --porcelain)"
    printf '%s revision=%s tree=%s\n' "$repo" "$revision" "$tree"
}
while read -r name repo revision tree _; do
    case "$name" in spin|cli|graph|pingora|nats) ;; *) exit 64 ;; esac
    fetch_exact "$repo" "$revision" "$tree" "$DEMO_ROOT/$name"
done < "$here/demos.tsv"
git -C "$DEMO_ROOT/spin" submodule update --init --recursive
compiler="$root/compiler"
read -r repo revision tree < <(awk -v key="$backend" '$1 == key {print $2,$3,$4}' "$here/compilers.tsv")
receipts=${BORROW_RECEIPTS:-"$root/receipts"}
platform=$(git -C "$here" rev-parse HEAD)
compare_reference() {
    read -r verifier_repo verifier_rev verifier_tree < <(awk '$1 == "verifier" {print $2,$3,$4}' "$here/compilers.tsv")
    test "$verifier_repo" = atto-lang/atto-borrow-checker.rs
    fetch_exact "$verifier_repo" "$verifier_rev" "$verifier_tree" "$root/reference"
    rustup toolchain install 1.99.1 --profile minimal
    (cd "$root/reference" && cargo +1.99.1 build --offline --locked --bin atto-borrow-conform)
    python3 -B "$here/cross_check.py" compare "$backend" "$revision" "$receipts" \
        --verifier "$root/reference/target/debug/atto-borrow-conform"
}
if [[ "$phase" == compare ]]; then
    python3 -B "$here/transfer.py" unpack "$backend" "$revision" "$platform" "$receipts" "${BORROW_BUNDLE:?}"
    compare_reference
    exit 0
fi
fetch_exact "$repo" "$revision" "$tree" "$compiler"
if [[ "$backend" == llvm || "$backend" == cranelift ]]; then
    read -r runtime_repo runtime_rev runtime_tree < <(awk '$1 == "runtime" {print $2,$3,$4}' "$here/compilers.tsv")
    fetch_exact "$runtime_repo" "$runtime_rev" "$runtime_tree" "$root/runtime"
fi
case "$backend" in
    java)
        (cd "$compiler" && mvn -B -ntp -q -DskipTests package \
          org.apache.maven.plugins:maven-dependency-plugin:3.7.0:build-classpath -Dmdep.outputFile=target/classpath.txt)
        cp="$compiler/target/classes:$(cat "$compiler/target/classpath.txt")"
        exporter=(java -cp "$cp" dev.oreslang.types.BorrowReportCli)
        driver=(java --enable-native-access=ALL-UNNAMED -cp "$cp" dev.oreslang.launcher.OresMain --platform=server)
        ;;
    net)
        (cd "$compiler" && dotnet build compiler/Ores.Net.Compiler -c Release)
        exporter=(dotnet "$compiler/compiler/Ores.Net.Compiler/bin/Release/net10.0/linux-x64/oresnet.dll")
        export MSBUILDDISABLENODEREUSE=1
        export ATTO_NET_SOURCE_RID=linux-x64 ATTO_NET_SOURCE_CACHE="$root/cache"
        driver=(python3 -B "$compiler/verification/run-native-source.py" --platform=server)
        ;;
    llvm)
        (cd "$compiler" && cargo build --locked --manifest-path nominal-compiler/Cargo.toml --bin atto-llvm)
        export ATTO_LLVM_COMPILER_ROOT="$compiler" ATTO_LLVM_SOURCE_RUNTIME="$root/runtime"
        export ATTO_LLVM_NOMINAL_COMPILER="$compiler/nominal-compiler/target/debug/atto-llvm"
        export ATTO_LLVM_NOMINAL_CACHE="$root/cache"
        exporter=("$ATTO_LLVM_NOMINAL_COMPILER")
        driver=(python3 -B "$compiler/scripts/replay-native-nominal-source.py" --platform=cli)
        ;;
    cranelift)
        (cd "$compiler" && cargo build --locked --bin orescranelift)
        export ATTO_CRANELIFT_REPLAY_COMPILER_ROOT="$compiler" ATTO_CRANELIFT_REPLAY_COMPILER_SHA="$revision"
        export ATTO_CRANELIFT_REPLAY_COMPILER_BINARY="$compiler/target/debug/orescranelift"
        export ATTO_CRANELIFT_REPLAY_RUNTIME_ROOT="$root/runtime" ATTO_CRANELIFT_REPLAY_RUNTIME_SHA="$runtime_rev"
        export ATTO_CRANELIFT_REPLAY_CACHE="$root/cache"
        exporter=("$ATTO_CRANELIFT_REPLAY_COMPILER_BINARY")
        driver=(python3 -B "$compiler/scripts/replay-cranelift-native.py" --platform=cli)
        ;;
    *) exit 64 ;;
esac
test -z "$(git -C "$compiler" status --porcelain)"
bash "$here/verify.sh" "$backend" "${driver[@]}"
python3 -B "$here/../borrow-suspension/check.py" "$backend" -- "${driver[@]}"

# Collect ordinary compiler decisions before even fetching the Rust reference.
exporter_json=$(python3 -c 'import json,sys; print(json.dumps(sys.argv[1:]))' "${exporter[@]}")
python3 -B "$here/cross_check.py" collect "$backend" "$revision" "$receipts" \
    --exporter "$exporter_json" --driver "${driver[@]}"
test -z "$(git -C "$compiler" status --porcelain)"
if [[ "$phase" == collect ]]; then
    python3 -B "$here/transfer.py" pack "$backend" "$revision" "$platform" "$receipts" "${BORROW_BUNDLE:?}"
else
    compare_reference
fi
