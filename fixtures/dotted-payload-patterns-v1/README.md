# Dotted unary payload patterns

These cases extend the [undotted guard fixtures](../adt-guard-v1) without
changing their pinned source. They follow the [explicit binding proposal](https://github.com/atto-lang/atto-spec/pull/767).

* **Capture and discard** use an inner arrow to declare an arm-local
  name and `_` to discard. A guard can read the matched value. Its failure
  must preserve the payload for the fallback. Both programs call the same
  function on several inputs so the return value and stdout test different
  paths.
* **Named comparison** is provisional. The positive case makes the same
  decisions as the guarded discard program, using `Err.(expected)` with
  a parameter in scope. The negative cases require name resolution and
  coverage checking. A parser rejection means the profile is unsupported
  and fails these checks.

From the repository root, using a trusted native Rust compiler build and Node
for the existing Wasm guest runner, select each profile separately.

```sh
export ATTOC_BIN=/absolute/path/to/attoc
scratch=$(mktemp -d)
rustc --edition 2021 --test tests/dotted_payload_patterns.rs -o "$scratch/dotted"
"$scratch/dotted" capture::
"$scratch/dotted" comparison::
```

Record the compiler revision and binary digest with each result. A pass
for capture alone establishes no comparison or cross-backend support.
