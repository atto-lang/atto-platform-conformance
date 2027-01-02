#!/bin/sh
# Build all six extra regular-host drivers in fresh output directories.
set -eu
test "$#" = 2 || exit 64
root=$(CDPATH= cd -- "$1" && pwd)
manager=$2
case "$manager" in /*) ;; *) exit 64 ;; esac
: "${ATTO_C_DRIVER:?set the absolute attoc-c executable}"
: "${ATTO_TRUFFLE_CP:?set the pinned JVM classpath}"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
llvm="$root/atto-source.llvm"
cxx=${CXX:-c++}
export ATTO_BUFFER_CHECKER="$tmp/checker"
checker() {
    "$cxx" -std=c++17 -I"$llvm/src/main/cpp" "$llvm/native-deps/buffer-check.cpp" "$@"
}
checker -o "$ATTO_BUFFER_CHECKER"
checker -DATTO_BUFFER_LIBRARY -fPIC -c -o "$tmp/checker.o"
sh "$llvm/native-deps/check-buffer.sh"
cmake -S "$root/atto-source.gcc" -B "$tmp/cmake" -DATTO_BUFFER_OBJECT="$tmp/checker.o"
cmake --build "$tmp/cmake"
mkdir "$tmp/gcc" "$tmp/zig" "$tmp/net"
ln -s "$tmp/cmake/attoc-gcc" "$tmp/gcc/driver"
printf 'pub const session = false;\npub const buffer = true;\n' > "$tmp/features.zig"
"${ZIG:-zig}" build-exe -j2 -lc "$tmp/checker.o" "$("$cxx" -print-file-name=libstdc++.so)" \
    "$("$cxx" -print-file-name=libgcc_s.so.1)" --dep features \
    -Mroot="$root/atto-source.zig/src/main.zig" -Mfeatures="$tmp/features.zig" -femit-bin="$tmp/zig/driver"
cp "$root/atto-source.net/driver" "$tmp/net/"
chmod 700 "$tmp/net/driver"
mkdir "$tmp/net/native-deps"
for f in Emitter.cs Emitter.csproj link.sh; do
    cp "$root/atto-source.net/native-deps/$f" "$tmp/net/native-deps/"
done
export ATTO_BUFFER_NET="$tmp/net" ATTO_BUFFER_GCC="$tmp/gcc" ATTO_BUFFER_ZIG="$tmp/zig"
rust_driver() {
    mkdir "$tmp/$1"
    (cd "$root/atto-source.$2" && cargo build --locked --bin "$3" --features native-buffer-v1 --target-dir "$tmp/$1/target")
    ln -s "$tmp/$1/target/debug/$3" "$tmp/$1/driver"
}
rust_driver rust rust attoc-rust
rust_driver rs rs/native oresc
rust_driver cranelift cranelift attoc-cranelift
export ATTO_BUFFER_RUST="$tmp/rust" ATTO_BUFFER_RS="$tmp/rs" ATTO_BUFFER_CRANELIFT="$tmp/cranelift"
node "$root/atto-platform-conformance/native-buffer-v1/check.mjs" "$root" "$manager"
