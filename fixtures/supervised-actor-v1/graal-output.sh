#!/bin/sh
# Invoke from the built atto-source.graal checkout. No synthetic lifecycle log.
set -eu
test "$#" -eq 1
test -s target/native/liboresthread.so
test -s target/supervised-classpath.txt
cp="target/classes:$(cat target/supervised-classpath.txt)"
exec java --enable-native-access=ALL-UNNAMED --sun-misc-unsafe-memory-access=allow \
    -Dores.thread.native.path="$PWD/target/native/liboresthread.so" \
    -Dpolyglot.engine.WarnInterpreterOnly=false -cp "$cp" \
    dev.oreslang.launcher.OresMain --mode=jit --no-core-log "$1"
