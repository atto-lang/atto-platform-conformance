# Receiver writes and permissions

These cases follow the [December 31 receiver decision](https://github.com/atto-lang/atto-spec/blob/main/decisions/2026-12-31-method-receivers-and-field-writes.md) and the [local binding permissions](https://github.com/atto-lang/atto-spec/blob/main/language/local-binding-mutability-v1.md). The method body determines whether an omitted receiver writes. An explicit `(self)` is a read-only promise. A receiver name and its mode never add a source argument.

| Fixture | Required result |
| --- | --- |
| updates, inferred, named | The same writes through explicit, implicit and named receivers yield 42 |
| chain | A third update yields 51 |
| two-fields | Updating one field preserves the other, yielding 51 |
| two-instances | Interleaved writes preserve separate owners, yielding 85 |
| immutable, inferred-immutable | Reject mutation through plain `let`, including when writing is inferred |
| hidden | Reject an inaccessible writer |
| arity | Reject a missing argument |
| readonly-promise | Reject a field write in a method declared with `(self)` |

The [receiver workflow](../../.github/workflows/implicit-receiver-v1.yml) runs the eleven [lexical cases](../implicit-receiver-v1) and these eleven cases separately on each compiler. Compilation failures must match the intended diagnostic. The positive cases require guest execution.

* Direct Java uses a JAR and a Native Image of the generated suite. Graal runs separately through a hosted polyglot context. No optimizing JIT claim is made.
* LLVM runs at O0 and O2. Forge links x86-64 assembly. .NET runs emitted CIL.
* Rust/Wasm uses `--features local-owner-permissions` to enforce the current referent rules. The compatibility default still allows writes through plain `let`. Wasm execution requires an import-free module.
* JavaScript uses the checked scalar class lowering and round-trips Program V2 IR before execution. JavaScript and Rust/Wasm also test overflow, sixteen and seventeen updates, renaming, subtraction, and malformed calls.

The library job checks each compiler's own locked units and upstream Git tree against atto-common-source. It does not require identical subsets or qualify every hosted library operation.
