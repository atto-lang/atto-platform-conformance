# Scalar callable differential cases

This suite extends the coverage in atto-lang/atto-platform-conformance#2394.
Each UTF-8 row in `cases.tsv` contains a unique ID, an i64 result or
`reject`, and a complete single-line Atto program, separated by tabs.
The registry SHA-256 is `7d772745fec8af8e1830cf9ddd66a1d62684a30029e1924dc399cfdf798557ef`.

Run the following from this directory with a fresh destination.

```sh
rustc --edition=2021 check.rs -o /tmp/callable-registry
/tmp/callable-registry /tmp/callable-fixtures
```

Extraction checks structure only. Run the identical TSV through
`tests/callable-registry-v1.test.mjs` in atto-source.js#1352 and
`Callable scalar guest parity` in atto-source.rs#2320. Check digest equality
across all three before comparing results. In the JS checkout use
`node --test tests/callable-registry-v1.test.mjs`. In Rust use
`cargo build --bin attoc` and compile each file with `attoc input.atto -o out.wasm`
in a fresh directory. Invoke the imported JS module or the instantiated
Wasm export main and compare exact signed BigInt values. Rejections require
a compiler diagnostic and no artifact. Treat timeouts, panics, startup errors
and missing cases as failures. Report execution host and compiler SHAs separately.

The 77 successes cover ordinary and explicit calls, subtraction, composition
order, staged curry, declared arity and every proper mask through arity five.
The 25 negatives exercise malformed markers, slot syntax, missing or excessive
arguments and context violations. A whole standalone double colon is admitted
only as a partial slot. Dollar slots remain canonical here. This finite profile
does not certify escaping environments, descriptors, methods, ownership or
JIT-free native hosting.
