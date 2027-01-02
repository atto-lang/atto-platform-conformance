#!/usr/bin/env bash
# Run on a fresh workspace containing pinned spec and compiler checkouts.
set -euo pipefail
backend=${1:?missing backend}
workspace=$PWD
unset PYTHONOPTIMIZE
RUNNER_TEMP=${RUNNER_TEMP:-$(mktemp -d)}
cd "atto-source.${backend%%-*}"
case "$backend" in
  java|graal|graal-image) ;;
  *) cmp ../atto-spec/conformance/pure-conditionals-scalar-v1.json tests/fixtures/pure-conditionals-scalar-v1.json ;;
esac
case "$backend" in
  java|graal)
    export JAVA_HOME="$JAVA_HOME_25_X64"
    export PATH="$JAVA_HOME/bin:$PATH"
    ;;
  graal-image)
    native-image --version
    mvn -B -ntp -Pnative-aot -DskipTests package
    target/ores-aot --build-info
    ;;
  net-aot)
    dotnet build compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj -c Release
    ;;
  js)
    node --test --test-reporter=tap tests/pure-conditionals.test.mjs | tee "$RUNNER_TEMP/conditional.tap"
    grep -Fx '# pass 9' "$RUNNER_TEMP/conditional.tap"
    grep -Fx '# skipped 0' "$RUNNER_TEMP/conditional.tap"
    ;;
  net)
    python3 scripts/test-pure-conditionals.py
    ;;
  rs)
    cargo +stable build --locked --bin attoc
    node tests/pure-conditionals.mjs target/debug/attoc
    cargo +stable test --locked --test conditional_library --test conditional_cleanup_guest_trace --test conditional_effect_guest_trace
    ;;
  forge)
    cmake -B build -DBUILD_TESTING=OFF -DCMAKE_CXX_COMPILER=clang++ -DCMAKE_CXX_FLAGS="-O0 -g0"
    cmake --build build --target oresforge -j2
    python3 tests/pure_conditionals_native.py build/oresforge
    ;;
  llvm)
    if ! test -f /usr/lib/llvm-18/lib/cmake/llvm/LLVMConfig.cmake; then sudo apt-get update -qq && sudo apt-get install -y llvm-18-dev clang-18; fi
    cmake -B build -DLLVM_DIR=/usr/lib/llvm-18/lib/cmake/llvm -DCMAKE_CXX_COMPILER=clang++-18 -DBUILD_TESTING=OFF -DCMAKE_CXX_FLAGS="-O0 -g0"
    cmake --build build --target oreslang-llvmc -j3
    python3 tests/pure_conditionals_native.py "$PWD/build/oreslang-llvmc" clang-18
    ;;
  cranelift)
    cargo +stable build --locked --bin orescranelift
    python3 tests/pure_conditionals.py
    ;;
  *) exit 2 ;;
esac
cd "$workspace"
python3 atto-platform-conformance/bin/conditional-expanded.py "$backend" "$workspace"
