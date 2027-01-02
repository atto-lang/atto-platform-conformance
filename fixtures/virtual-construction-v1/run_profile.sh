#!/usr/bin/env bash
# From the parent of atto-platform-conformance and atto-source.<backend>.
set -euo pipefail
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
case "${1:?expected a profile}" in
  java)
    cd atto-source.java
    mvn -B -ntp -Dtest=ClosedStructTest test dependency:build-classpath -Dmdep.outputFile=target/struct-cp >"$scratch"/mvn 2>&1 || { tail -58 "$scratch"/mvn; exit 1; }
    tail -14 "$scratch"/mvn
    export CP="target/test-classes:target/classes:$(cat target/struct-cp)"
    python3 -B ../atto-platform-conformance/fixtures/virtual-construction-v1/class_lifecycle.py
    mkdir -p target/struct-index
    java -m jdk.compiler/com.sun.tools.javac.Main -proc:none -d target/struct-index src/main/java/dev/oreslang/parser/StructOverloads.java ../atto-platform-conformance/fixtures/virtual-construction-v1/StructIndexCheck.java
    java -Xmx128m -cp target/struct-index dev.oreslang.parser.StructIndexCheck
    native-image --version
    bash scripts/build-struct-aot.sh
    javac -proc:none -cp target/struct-compiler -d target/struct-compiler scripts/StructImageInputs.java
    python3 -B ../atto-platform-conformance/fixtures/virtual-construction-v1/qualify_expanded.py native-image target/struct-compiler
    ;;
  graal)
    export JAVA_HOME="${JAVA_HOME_25_X64:-$JAVA_HOME}"
    export PATH="$JAVA_HOME/bin:$PATH"
    cd atto-source.graal
    mvn -B -ntp -Dtest=ClosedStructTest test dependency:build-classpath -Dmdep.outputFile=target/struct-cp >"$scratch"/mvn 2>&1 || { tail -58 "$scratch"/mvn; exit 1; }
    tail -14 "$scratch"/mvn
    export CP="target/test-classes:target/classes:$(cat target/struct-cp)"
    python3 -B ../atto-platform-conformance/fixtures/virtual-construction-v1/class_lifecycle.py
    mkdir -p target/struct-index
    java -m jdk.compiler/com.sun.tools.javac.Main -proc:none -d target/struct-index src/main/java/dev/oreslang/parser/StructOverloads.java ../atto-platform-conformance/fixtures/virtual-construction-v1/StructIndexCheck.java
    java -Xmx128m -cp target/struct-index dev.oreslang.parser.StructIndexCheck
    python3 -B ../atto-platform-conformance/fixtures/virtual-construction-v1/qualify_expanded.py truffle "$CP"
    ;;
  jit|hybrid)
    cd atto-source.graal
    mvn -B -ntp -Dgraalvm.version=25.0.4 dependency:build-classpath -Dmdep.outputFile=target/struct-cp | tail -18
    root=src/main/java/dev/oreslang
    deps=$(tr : '\n' <target/struct-cp | grep -E '/org/graalvm/(truffle|sdk|polyglot|shadowed)/' | paste -sd:)
    mkdir -p target/struct-only
    mvn -B -ntp dependency:get -Dartifact=org.graalvm.truffle:truffle-dsl-processor:25.0.4 | tail -8
    processor="$HOME/.m2/repository/org/graalvm/truffle/truffle-dsl-processor/25.0.4/truffle-dsl-processor-25.0.4.jar"
    javac -processorpath "$processor:$deps" -cp "$deps" -d target/struct-only "$root"/parser/{Token,Lexer,SourceAdmissionV1,RawStringFence,TemplateBoundaries,PipeTemplateText,StructOverloads,ClosedStructLowering}.java "$root"/runtime/OresSymbol.java "$root"/compiler/StructPlanRoot.java scripts/StructTierSuite.java scripts/StructTierLanguage.java
    test -s target/struct-only/META-INF/services/com.oracle.truffle.api.provider.TruffleLanguageProvider
    if [[ $1 == jit ]]; then
      python3 -B ../atto-platform-conformance/fixtures/virtual-construction-v1/qualify_expanded.py jit "target/struct-only:$deps"
    else
      native-image --no-fallback --initialize-at-build-time=dev.oreslang.StructTierLanguageProvider -O1 -J-Xmx5g -Dgraalvm.locatorDisabled=true -p "$deps" --add-modules=org.graalvm.truffle,org.graalvm.truffle.runtime -cp target/struct-only dev.oreslang.StructTierSuite -o "$scratch"/struct-hybrid
      python3 -B ../atto-platform-conformance/fixtures/virtual-construction-v1/qualify_expanded.py hybrid "$scratch"/struct-hybrid
    fi
    ;;
  net)
    cd atto-source.net
    dotnet --version
    dotnet build compiler/Atto.Cil.Compiler -c Release -o "$scratch"/cil | tail -18
    python3 -B verification/struct_values.py "$scratch"/cil/Atto.Cil.Compiler.dll ../atto-platform-conformance/fixtures/virtual-construction-v1 --expanded
    ;;
  forge)
    cd atto-source.forge
    g++ -std=c++20 -O2 -I. -Iinclude compiler/{frontend,ir}.cpp codegen/native.cpp tests/struct_guest.cpp -o "$scratch"/struct_guest
    python3 -B tests/struct_parity.py "$scratch"/struct_guest ../atto-platform-conformance/fixtures/virtual-construction-v1 --expanded
    clang++ -std=c++20 -O1 -g -fsanitize=undefined,address -fno-sanitize-recover=all -I. -Iinclude compiler/{frontend,ir}.cpp codegen/native.cpp tests/struct_values.cpp -o "$scratch"/struct_values
    "$scratch"/struct_values
    ;;
  rs)
    cd atto-source.rs
    export CARGO_BUILD_JOBS=2 CARGO_PROFILE_DEV_DEBUG=0
    rustc --version
    cargo build --locked --manifest-path native/Cargo.toml --bin oresc >"$scratch"/build 2>&1 || { tail -45 "$scratch"/build; exit 1; }
    python3 -B native/tests/struct_values.py native/target/debug/oresc ../atto-platform-conformance/fixtures/virtual-construction-v1
    cargo check --locked --manifest-path native/Cargo.toml --bin oresc --no-default-features >"$scratch"/no-default 2>&1 || { tail -30 "$scratch"/no-default; exit 1; }
    tail -4 "$scratch"/no-default
    ;;
  js)
    google-chrome --version
    node --version
    python3 -B atto-platform-conformance/fixtures/virtual-construction-v1/qualify_browser.py atto-source.js/src 2>"$scratch"/browser || { tail -22 "$scratch"/browser; exit 1; }
    ;;
  llvm)
    cd atto-source.llvm/frontend
    cargo build --bin attoc >"$scratch"/build 2>&1 || { tail -38 "$scratch"/build; exit 1; }
    OPT=$(find /usr/lib/llvm-*/bin -name opt -type f | sort -V | tail -1)
    export OPT
    test -x "$OPT"
    export CLANG="$(dirname "$OPT")/clang"
    "$CLANG" --version
    python3 -B tests/struct_llvm_ir.py target/debug/attoc ../../atto-platform-conformance/fixtures/virtual-construction-v1
    node ../../atto-platform-conformance/fixtures/virtual-construction-v1/qualify_node.mjs llvm/native-c target/debug/attoc
    node ../../atto-platform-conformance/fixtures/virtual-construction-v1/qualify_node.mjs llvm/wasm target/debug/attoc
    ;;
  *) echo "Unknown profile $1" >&2; exit 2 ;;
esac
