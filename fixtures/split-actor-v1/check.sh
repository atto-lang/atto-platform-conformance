#!/usr/bin/env bash
# Run from a clean checkout of the compiler under test.
set -euo pipefail
case ${1-} in
  java-jvm|java-native-image|graal-truffle|graal-optimizing) mode=$1 ;;
  *) echo "usage: $0 java-jvm|java-native-image|graal-truffle|graal-optimizing" >&2; exit 2 ;;
esac
here=$(cd "$(dirname "$0")" && pwd)
root=$PWD
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
unset JAVA_TOOL_OPTIONS JDK_JAVA_OPTIONS _JAVA_OPTIONS
export LC_ALL=C
mvn -B -ntp -q -DskipTests clean compile dependency:build-classpath -Dmdep.outputFile=target/classpath.txt
test -s target/native/liboresthread.so
export LD_LIBRARY_PATH="$root/target/native${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
cp="$root/target/classes:$(cat target/classpath.txt)"
flags=(--enable-native-access=ALL-UNNAMED --sun-misc-unsafe-memory-access=allow)
cd "$tmp"
cp "$here/ledger.atto" main.atto
sed 's/ledger.send(5);/ledger.send("wrong");/' main.atto > invalid.atto
printf '2 102\n7 214\n11 325\n' > expected
printf 'actor Ledger restarted after a failure: post-commit failure\n' > restart
fail() {
  cat out err >&2
  echo "$mode: $1" >&2
  exit 1
}
if [[ $mode == java-* ]]; then
  compiler=(java "${flags[@]}" -cp "$cp" dev.oreslang.compiler.ActorProgramAotCli)
  bad=("${compiler[@]}" invalid.atto rejected)
else
  if [[ $mode == graal-truffle ]]; then
    flags+=(-Dtruffle.UseFallbackRuntime=true -Dpolyglot.engine.WarnInterpreterOnly=false)
    target='com.oracle.truffle.api.impl.DefaultCallTarget'
  else
    flags+=(-XX:+UnlockExperimentalVMOptions -XX:+EnableJVMCI)
    target='com.oracle.truffle.runtime.OptimizedCallTarget'
  fi
  truffle=(java "${flags[@]}" -Xlog:class+load=info:file=classes.log -cp "$cp"
           dev.oreslang.launcher.OresMain --mode=jit --no-core-log)
  bad=("${truffle[@]}" invalid.atto)
fi
rc=0
timeout 60 "${bad[@]}" >out 2>err || rc=$?
[[ $rc -gt 0 && $rc -lt 124 && ! -s out ]] || fail 'wrong rejection status or output'
grep -Fq "ActorRef.send mailbox value for actor 'Ledger'" err || fail 'wrong rejection'
grep -Fq 'but expected INT' err || fail 'missing required type'
[[ ! -d rejected || -z $(find rejected -type f -print -quit) ]] || fail 'published invalid guest'
rm -f invalid.atto classes.log

if [[ $mode == java-* ]]; then
  main=$(timeout 90 "${compiler[@]}" main.atto classes)
  [[ $main =~ ^dev\.oreslang\.generated\.ActorProgram_[0-9a-f]{64}$ ]]
  test -s "classes/${main//./\/}.class"
  jar --create --file guest.jar --main-class "$main" -C classes .
  rm -rf main.atto classes
  # Runtime classes only. No Maven dependencies, source file or compiler launcher.
  runtime="$tmp/guest.jar:$root/target/classes"
  if [[ $mode == java-native-image ]]; then
    native-image --no-fallback -Ob --enable-native-access=ALL-UNNAMED \
      -Dores.native.build-mode=aot -Dores.native.ref-mode=compressed32 -H:+UseCompressedReferences \
      -cp "$runtime" -o guest "$main"
    rm guest.jar
    run=("$tmp/guest")
  else
    run=(java "${flags[@]}" -XX:+UnlockExperimentalVMOptions -XX:-UseJVMCICompiler -Xint -Xlog:class+load=info:file=classes.log -cp "$runtime" "$main")
  fi
else
  run=("${truffle[@]}" main.atto)
fi
for attempt in 1 2 3; do
  rm -f classes.log
  timeout 60 "${run[@]}" >out 2>err || fail 'guest failed or timed out'
  cmp expected out && cmp restart err || fail 'state, ordering or restart mismatch'
  if [[ $mode == java-jvm ]]; then
    grep -Fq 'dev.oreslang.runtime.CompiledActorGuest source:' classes.log || fail 'missing compiled guest'
    if grep -Eq 'com\.oracle\.truffle\.|dev\.oreslang\.(parser\.|nodes\.OresEvalRootNode|launcher\.OresMain)' classes.log; then
      fail 'direct execution loaded the parser or evaluator'
    fi
  elif [[ $mode == graal-* ]]; then
    grep -Fq 'dev.oreslang.OresLanguage source:' classes.log || fail 'missing Truffle language'
    grep -Fq "$target source:" classes.log || fail "missing $target"
  fi
done
printf '%s PASS, wrong type rejected, three runs with one restart each\n' "$mode"
cat out
