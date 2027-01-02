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

## Expanded qualification

Append `--shared` to a command above to run the current common suite.
It has 1,106 distinct programs per compiler, including 869 paired programs
and 237 rejections. To investigate a failure, run the individual profile
instead. The eight constituent profiles are listed below and in the earlier
sections on `--methods`, `--constructors` and `--bindings`.

| Profile | Paired programs | Rejections | Scope |
| --- | ---: | ---: | --- |
| `--expanded` | 829 | 229 | Base suite plus four-parameter binding |
| `--expressions` | 12 | 0 | Positional locals, arithmetic, function results, grouped nested calls |
| `--defaults` | 6 | 0 | Boolean and string literals, omission, shorthand and overrides |
| `--diagnostics` | 0 | 4 | Require the unknown, duplicate, missing and ordering codes |
| `--contexts` | 9 | 0 | Standalone calls, local initializers and equality in a value |

The expanded profile includes the original 194 programs. For each of 24
argument orders, the first three label styles vary independently. The
fourth is their sum modulo three. Every choice of any three positions
therefore sees all 27 style combinations. A decimal result of 1234 tests
the slot order. Each order also has three spellings of three invalid
bindings. The unknown label has a declared lexical value so an unresolved
variable cannot by itself explain the failure.

In the statement examples `connect` returns `void` so the examples also run
on compilers that forbid discarding an integer result. The initializers
check the host string and return the port. The equality case distinguishes
the label separator in `ok=host == "api.com"` from the comparison operator.
Only the diagnostics profile requires specific error codes. Run
`python3 -B -m unittest test_matrix` from this directory to verify generation.

For parallel runs add `--shard INDEX/COUNT`. Run every integer index from
zero through COUNT minus one on the same build. Shards select disjoint
round-robin subsets. For instance, `--expanded --shard 0/4` selects the
cases numbered 0, 4, 8 and so on. A single shard cannot qualify the whole suite.

## Additional compiler capabilities

Run these profiles separately on compilers with the corresponding features.
They do not contribute to the shared total.

| Profile | Paired programs | Scope |
| --- | ---: | --- |
| `--inference` | 3 | Infer two different types after argument reordering and preserve a false value |
| `--dispatch` | 8 | Static method, static factory with and without an overload, free factory |
| `--inheritance` | 4 | Inherited method with and without a different-arity method on the child |

The factory and inheritance checks use Boolean methods to verify that the
argument order produces 42. Static factory overloads do not establish support
for multiple constructor declarations.

For a local JavaScript compiler timing sample run
`node scripts/named-calls/benchmark-js.mjs "$JS"` from the repository root.
The script checks identical output and executes the result. It alternates two
256-call inputs, skips two warm-up rounds and reports 12 process CPU samples
for each input. Peak memory covers the whole process. Shared machine load
and garbage collection affect timings, so use the samples for investigation
without inferring a speedup or setting a release threshold.

## Comparing a native integration build

After running the guest tests on a baseline, compile the same cases with
both executables. Replace the two paths with distinct builds of the same
compiler. Use `cranelift` in place of `llvm` for host objects.

```sh
python3 scripts/named-calls/compare_native.py llvm "$BASELINE" "$CANDIDATE" --extras
```

This checks byte equality among all four outputs for each accepted pair.
Both builds must reject invalid sources without leaving an artifact.
`--extras` adds inference and dispatch. The digest for each profile hashes
the concatenation of the binary SHA-256 digests of accepted source outputs
in generation order. This command performs no linking or execution. For a
separate guest check on the integration build use `matrix.py --contexts`
with the candidate compiler and the native runtime arguments above.
