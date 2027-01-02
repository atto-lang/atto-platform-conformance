# Virtual construction v1

Each row in `manifest.tsv` gives an independent UTF-8 Atto source and either the exact signed integer result of main or `reject`. A rejection requires a language diagnostic before code generation. A crash, timeout, missing compiler, partial output or runtime trap fails the case. Six programs must return 42 and fourteen must reject.

The prefix controls differ from their qualified counterparts by a single construction expression. Compare checked lowering or executable output and execute both. The independent-value case constructs a second value before reading the first. The incomplete case removes a required initializer from the zero-argument constructor.

From this directory run `rustc --edition 2021 --test corpus.rs -o /tmp/virtual-tests && /tmp/virtual-tests` to check corpus integrity. Compiler execution is a separate gate. The common subset covers fieldless classes and scalar attached structs. It does not certify allocator selection, actor startup, native class ABI or failure cleanup.

See atto-lang/atto-spec#948.

## Positional struct construction

Run [the six additional cases](positional/manifest.tsv) relative to their own directory. The original 20-case manifest and its Rust integrity test remain scoped to the top level. Apply the same diagnostic and execution criteria to both suites.

| Expression | Expected behavior |
| --- | --- |
| `Abcd::make(42, false)` | The constructor adds one. Main returns 43. |
| `Abcd::make{42, false}` | Direct initialization in field declaration order. Main returns 42. |

The positive sources differ only in delimiters. Reject missing, extra and mistyped fields. The missing-field case has a matching one-argument constructor. The invalid parenthesized call matches the fields but has no matching constructor. Neither may fall back to the other operation.

This suite uses grouped `with` declarations. The positional manifest does not measure out-of-line declaration support.

## Empty shapes

Run [empty-shapes-v1.json](empty-shapes-v1.json) as a separate suite. Eight programs return 42 and nine require compile-time rejection. Each case supplies a complete source and an expected result or diagnostic category. Require rejection before code generation.

`A::make{}` builds a fieldless A without selecting a constructor. `A::make()` invokes an applicable constructor. The paired cases check required and ambiguous constructors, a nonempty shape with a zero-argument constructor, and nominal values that occupy no scalar slots. An enclosing shape must still receive the correct fieldless value in its declared position.

## Declaration equivalence

Run [owner-attachments-v1.json](owner-attachments-v1.json) independently. Nine programs return 42 and six require compile-time rejection. Check both constructor headers, an out-of-line method, declarations before the owner, mixed inline and external overloads, and both construction delimiters. Reject unknown owners, incomplete initialization and duplicate signatures even across different declaration forms.

Use this additional program as a separate execution check. Expect 42.

```atto
define struct Abcd as
    int foo;
    bool bar;
end
define constructor on Abcd(int x) {
    self.foo = x + 1;
    self.bar = true;
}
define mtd on Abcd read(): int { return self.foo; }
pub fnc main(): int {
    const Abcd a = Abcd::make(40);
    const Abcd b = Abcd::make{1, false};
    return a.read() + b.foo;
}
```

Repeat with each header below replacing the constructor header. Also move the constructor before its owner, change the struct delimiters to braces and compare with attached lowering.

- `define constructor on Abcd with (int x)`
- `define pub constructor on Abcd(int x)`
- `define pub constructor on Abcd with (int x)`
- `constructor (Abcd)(int x): self`

Reject an unknown owner, a missing required field assignment or two declarations of the same signature across spellings. Check an ordinary field named `on` as a contextual keyword control. Same-module tests cannot establish external visibility.

## Opt-in overload checks

For both methods and constructors, run each family in both declaration orders. Repeat with one member moved out of line.

| Parameter lists | Supplied arguments | Required outcome |
| --- | --- | --- |
| `(int x)`, `(bool x)` | `(false)` | Boolean overload |
| `(int x)`, `(int x, bool b? ??= false)` | `(1)` | Fully supplied overload |
| `(int x, int y? ??= 2)` | `(1)` | Bind y to 2 |
| Same | `(1, 0)` | Preserve explicit zero |
| `(int x, int y? ??= 2)`, `(int x, bool b? ??= false)` | `(1)` | Ambiguous call |
| `(int x)`, `(int y? ??= 1)` | Any | Duplicate declaration |

Use distinct observable returns or field writes. Run the separate [overload manifest](overloads/manifest.tsv) with scalar omission defaults and constructor delegation enabled. Eight programs return the listed integer. Five require a compile-time diagnostic for ambiguity, duplicate signature or a delegation cycle. Unsupported syntax alone cannot satisfy a negative case.

## Scalar Option overloads

[The Option contract](option-overloads-v1.json) exercises 17 successful programs and seven compile-time diagnostic cases. Run `node scripts/named-overloads-v1.mjs ../atto-platform-conformance/fixtures/virtual-construction-v1/option-overloads-v1.json` in the JS checkout. The existing [named contract](named-overloads-v1.json) runs through the same checker with its own digest.

The opt-in profile distinguishes required `int? x` from omittable `int? x?`. An explicit `None` selects only the None fallback. An absent slot, `omit` or `_` selects only the omission fallback. Forwarding a resolved parameter supplies its value. An untyped None that still matches multiple Option payload types is ambiguous. Scalar arguments never lift to Some during selection. These cases cover int and bool payloads with literal defaults. Nested Option payloads and computed defaults remain outside this suite.

## Bounded scalar generics

The [generic cases](generic-overloads-v1.json) exercise seven guest results and six compile-time rejections. Run `node scripts/named-overloads-v1.mjs ../atto-platform-conformance/fixtures/virtual-construction-v1/generic-overloads-v1.json` in the JS checkout with the matching runner. The profile enables `genericOverloads` and `omissionDefaults`.

An owner has one explicit int or bool parameter. Check both instantiations even if only one is used. Keep their nominal identities distinct. A method may infer scalar variables from supplied arguments. Repeated occurrences must agree. Reject two equal-length signatures if any independent substitution makes every slot equal. A return annotation cannot distinguish signatures. The compiler emits direct calls. This experimental profile excludes generic bounds, nested generic arguments and generic defaults.

Run `z3 generic-overload.smt2` in this directory. Expect unsat, sat, unsat, unsat, sat, unsat. The [model](generic-overload.smt2) compares equality closure with exhaustive substitution for two local variables per declaration and two scalar types, and checks post-filter precedence for three candidates. It does not certify an implementation. The JS differential test checks 5,888 source cases separately.

## Initialized class field reads

The 16 programs in [initialized-reads-v1.json](initialized-reads-v1.json) cover classes whose fields are deferred final integers. A read requires a prior assignment on every path to the read. A branch guard cannot rely on assignments in preceding sibling arms. An assignment cannot initialize its own right-hand side. Passing the partially constructed receiver to another function must fail.

Run the paired check from the atto-source.llvm checkout with Node and Clang available.

```sh
node frontend/tests/initialized_reads.mjs "$FIXTURES/initialized-reads-v1.json" frontend/target/debug/attoc target/debug/atto-llvm
```

Six programs must return their declared values on Wasm and at both native optimization levels. Ten must fail compilation with a field initialization, native admission or borrow diagnostic and leave no output artifact. This suite covers integer fields only. It does not exercise resource destructors.

## Independent JVM execution profiles

The pinned runner checks the five JSON suites (67 returns and 48 denials) plus the separate 13-program overload manifest (8 returns and 5 denials). It fails on drift, wrong primary diagnostics, an artifact from a rejected input or a mismatched full-width result. Use sibling checkouts and run from the conformance repository root.

```sh
(cd ../atto-source.java && bash scripts/build-struct-aot.sh)
python3 fixtures/virtual-construction-v1/qualify_structs.py java/jvm ../atto-source.java/target/struct-compiler

(cd ../atto-source.graal && mvn -B -ntp test-compile dependency:build-classpath -Dmdep.outputFile=target/struct-cp)
GRAAL=../atto-source.graal/target
python3 fixtures/virtual-construction-v1/qualify_structs.py graal/truffle "$GRAAL/test-classes:$GRAAL/classes:$(cat "$GRAAL/struct-cp")"
```

For direct Java the runner deletes the input source and runs the resulting standalone JAR under `java.base` with JVM JIT disabled. For Graal it invokes the production checker before running positive cases in a Truffle Context. Negative cases must fail before guest execution. Keep the output and exact backend revision for each run. Neither profile qualifies optimized guest JIT, hybrid or Native Image. An unavailable JDK, Maven dependency, or runner is not a language rejection.

## Closed struct results

Each execution path in the table produced 75 expected signed integer results. Each compiler invocation profile rejected the 53 invalid inputs with the expected diagnostic category. CoreCLR and NativeAOT share one CIL compilation pass. The two Forge compiler builds repeat one assembly path. The pinned set combines 115 JSON cases and 13 [overload controls](overloads/manifest.tsv) including delegation, cycle detection and tied calls. It excludes the separate positional, class, ownership and cleanup suites.

| Tested source | Execution path | Test log |
| --- | --- | --- |
| [atto-source.java](https://github.com/atto-lang/atto-source.java/tree/e181255341a812051a15d5b92bd094ef557711f1) at `e181255341` | Direct JVM JAR with `java.base` and `-Xint` | [Run 53242190155](https://github.com/ores-data-platform-test/atto-ci/actions/runs/53242190155) |
| [atto-source.graal](https://github.com/atto-lang/atto-source.graal/tree/b5fb4b941191343d12a5e234e411920e253872c4) at `b5fb4b9411` | Truffle guest through `Context.eval` | [Run 53242190155](https://github.com/ores-data-platform-test/atto-ci/actions/runs/53242190155) |
| [atto-source.net](https://github.com/atto-lang/atto-source.net/tree/e4ca54a89d86ff93988c24307507718cceeea0f1) at `e4ca54a89d` | CoreCLR and Linux x64 NativeAOT from the same 75 generated assemblies | [Run 53243705054](https://github.com/ores-data-platform-test/atto-ci/actions/runs/53243705054) |
| [atto-source.rs](https://github.com/atto-lang/atto-source.rs/tree/5661bf21ac8d92981b9927b257e380e7b218c855) at `5661bf21ac` | Linux x64 Cranelift object with a signed i64 observer | [Run 53243267081](https://github.com/ores-data-platform-test/atto-ci/actions/runs/53243267081) |
| [atto-source.forge](https://github.com/atto-lang/atto-source.forge/tree/723d9bfc87904606ebc15ff42d7a239ae162a4ce) at `723d9bfc87` | Linux x64 assembly linked and executed with ordinary and sanitized compiler builds | [Run 53244019081](https://github.com/ores-data-platform-test/atto-ci/actions/runs/53244019081) |
| [atto-source.js](https://github.com/atto-lang/atto-source.js/tree/821ca102c707543302cfbe9a9414046e64966eb4) at `821ca102c7` | Attached struct ESM on Node | [Run 53244466050](https://github.com/ores-data-platform-test/atto-ci/actions/runs/53244466050) |
| [atto-source.llvm](https://github.com/atto-lang/atto-source.llvm/tree/80dd9898cbeb643e67ad1cd34e184f14eed36471) at `80dd9898cb` | Frontend Wasm on Node and generated C compiled with `cc -O2` | [Run 53244466050](https://github.com/ores-data-platform-test/atto-ci/actions/runs/53244466050) |
| [atto-source.rs](https://github.com/atto-lang/atto-source.rs/tree/5661bf21ac8d92981b9927b257e380e7b218c855) at `5661bf21ac` | Rust-generated Wasm and ESM on Node | [Run 53244466050](https://github.com/ores-data-platform-test/atto-ci/actions/runs/53244466050) |

These runs give partial coverage of immutable closed values. The runners verify the Git trees and blob contents, and the fixture readers check content digests. Access to the test logs requires access to the CI repository. Reproduce the checks using the linked public revisions. Release qualification still needs retained artifact digests and broader coverage.

Keep Java Native Image, optimizing Graal JIT, hybrid execution, browser execution, Forge JIT and direct LLVM IR emission separate. The generated C and Wasm results cover two modes of the LLVM repository's frontend. They give no pass credit to the direct LLVM pipeline. Rust's Cranelift emitter is separate from the standalone Cranelift compiler repository.

### Node and generated C

Run from the conformance repository root with Python 3, Node, Rust and a Linux C compiler available. The JavaScript profile checks the emitter's diagnostic category and reason. The Rust and LLVM profiles check the primary diagnostic code and require no output on rejection. The C host prints a signed i64 so values outside the process exit range remain observable.

```sh
suite=fixtures/virtual-construction-v1/qualify_node.mjs
node "$suite" js/node ../atto-source.js/src/attached-struct-v1.mjs
(cd ../atto-source.rs && cargo build --bin attoc)
node "$suite" rs/wasm ../atto-source.rs/target/debug/attoc
node "$suite" rs/js ../atto-source.rs/target/debug/attoc
(cd ../atto-source.llvm/frontend && cargo build --bin attoc)
node "$suite" llvm/wasm ../atto-source.llvm/frontend/target/debug/attoc
node "$suite" llvm/native-c ../atto-source.llvm/frontend/target/debug/attoc
```

For the other paths use the JVM commands above and the [native Rust](https://github.com/atto-lang/atto-source.rs/blob/main/native/STRUCT_VALUES.md), [CIL](https://github.com/atto-lang/atto-source.net/blob/main/verification/struct_values.md) and [Forge](https://github.com/atto-lang/atto-source.forge/blob/main/tests/struct_parity.py) instructions. Pass this fixture directory to each test.

### Expanded static overload suite

`static_overloads.py` pins 538 distinct programs and expected outcomes. The original 128 cases are a subset. The expansion crosses constructor attachment style, field delimiters, parameter spelling and declaration order. It checks complete typed matches, holes, named arguments, defaults referring to earlier parameters, ambiguous overloads and illegal uses of partially initialized `self`.

* `A::make{}` initializes an empty shape directly, including when no zero-argument overload can win.
* `A::make()` performs constructor resolution. The argument count can eliminate candidates. Selection also needs static types, supplied positions and valid omissions.
* `int x` and `x: int` describe the same parameter. Omission defaults are checked at declaration and evaluated in formal order for the chosen overload. Supplied `None` remains distinct from an omitted argument.

Positive cases compare full signed results for 377 programs. The 161 negative cases check primary diagnostics during compilation. Only the positive programs run in the emitted image. A separate `class_lifecycle.py` checks the 25 class constructor programs using the launcher on the classpath in `CP`. The historical multi-compiler evidence stays tied to the original source revisions.

For the Java compiler, use the following from its repository root with JDK 21 or newer.

```sh
suite=../atto-platform-conformance/fixtures/virtual-construction-v1
bash scripts/build-struct-aot.sh
java -m jdk.compiler/com.sun.tools.javac.Main -proc:none -cp target/struct-compiler -d target/struct-compiler scripts/StructImageInputs.java
python3 -B "$suite/qualify_expanded.py" jvm target/struct-compiler
java -m jdk.compiler/com.sun.tools.javac.Main -proc:none -cp target/struct-compiler -d target/struct-compiler "$suite/StructIndexCheck.java"
java -Xmx128m -cp target/struct-compiler dev.oreslang.parser.StructIndexCheck
```

On Linux with GraalVM, use `native-image` in place of `jvm` to add an isolated Native Image execution. In the separate Graal repository `truffle` exercises normal hosted evaluation. The `jit` and `hybrid` drivers test an opt-in closed scalar plan with compiled-code observations. They need compatible runtime and Truffle versions. Neither driver grants coverage to an arbitrary scheduled application.

The Java index check compares 74,880 selections with a simple scan in both declaration orders. The timing loop constructs synthetic overload families with 1 through 10,000 members and queries exact and omitted signatures under a 128 MiB heap limit. Timings are informational. They do not change the source admission bound of 128 specialized members.
