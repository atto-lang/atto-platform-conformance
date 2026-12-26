# Virtual construction v1

Each row in `manifest.tsv` gives an independent UTF-8 Atto source and either the exact signed integer result of main or `reject`. A rejection requires a language diagnostic before code generation. A crash, timeout, missing compiler, partial output or runtime trap fails the case. Six programs must return 42 and fourteen must reject.

The prefix controls differ from their qualified counterparts by a single construction expression. Compare checked lowering or executable output and execute both. The independent-value case constructs a second value before reading the first. The incomplete case removes a required initializer from the zero-argument constructor.

From this directory run `rustc --edition 2021 --test corpus.rs -o /tmp/virtual-tests && /tmp/virtual-tests` to check corpus integrity. Compiler execution is a separate gate. The common subset covers fieldless classes and scalar attached structs. It does not certify allocator selection, actor startup, native class ABI or failure cleanup.

See atto-lang/atto-spec#948.
