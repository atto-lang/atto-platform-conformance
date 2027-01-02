# Differential named call tests

Use Python 3.9+, Node 22+ and **trusted local builds**. The runner executes
the compiled programs. Run these commands from the platform repository.
Use absolute compiler paths. On macOS, use a Clang build with LLVM IR input
support. The two native compilers share the C runtime sources.

```sh
matrix=scripts/named-calls/matrix.py
runtime=$LLVM/src/main/cpp/oreslang/runtime
python3 "$matrix" llvm --compiler "$LLVM/nominal-compiler/target/debug/atto-llvm" --runtime "$runtime" --cc "$CLANG"
python3 "$matrix" cranelift --compiler "$CLIF/target/debug/orescranelift" --runtime "$runtime" --cc "$CLANG"
python3 "$matrix" js --compiler "$JS"
python3 "$matrix" rs --compiler "$RS/target/debug/attoc"
python3 "$matrix" java --jdk "$JDK" --classpath "$JAVA/target/classes:$JAVA_DEPS"
python3 "$matrix" graal --jdk "$GRAALVM" --classpath "$GRAAL/target/classes:$GRAAL_DEPS"
```

For each JVM build, supply its own compiled classes and Maven runtime
dependencies. The driver prints the Truffle runtime name. Use an optimizing
GraalVM for the Graal run. These commands exercise strict checking and guest
execution. Check static classfile generation separately with the compiler's
`StaticNominalAotCompilerTest` and `StrictAttoPrimitiveBytecodeTest`.

The runner starts with the 26 registry cases. It adds three calls with a
leading positional literal and three with aligned continuation lines. It
then tries all six orders and all 27 combinations of explicit colon, equals
and shorthand for three parameters. Different digits in the result expose
incorrect slot placement. Each of 181 accepted cases has a parenthesized
control. Thirteen invalid programs must fail before guest execution.

For LLVM, Cranelift, Rust/Wasm and JS the runner compares the emitted bytes
of each pair. The native runs link and execute the shared artifact once per
pair. Each JVM run executes both forms. The return values must also match
the independently declared integer. A successful run gives no performance
guarantee, diagnostic-category proof or support claim for other profiles.

For backends with nominal methods, add `--methods` to run three additional
pairs independently. They check a method on a local instance, a grouped
call inside arithmetic, and a Boolean shorthand argument. These are outside
the 194-case count in [local-results.json](local-results.json). The JVM
records there used incrementally compiled parser, checker and emitter
classes ahead of the matching Maven classes on the classpath. The Java
run used Temurin 25 and the Graal run used Oracle GraalVM 25.

Two further profiles run independently on LLVM, Cranelift, Java, Graal and JS.
Append one flag at a time to the commands above.

| Flag | Paired programs | Rejections | What the programs check |
| --- | ---: | ---: | --- |
| `--constructors` | 4 | 2 | `new Counter` and `Counter::new`, shorthand, indentation, field labels and duplicates |
| `--bindings` | 6 | 2 | Generic identity, leading and trailing integer defaults, explicit override, required and unknown arguments |

Together with `--methods` and the base suite this makes 211 cases per
compiler, including 194 paired programs and 17 rejections. The default
examples exercise integer literals on ordinary file-level functions.
These profiles do not qualify arbitrary default expressions, generic
specializations, object layouts or actor runtimes.
