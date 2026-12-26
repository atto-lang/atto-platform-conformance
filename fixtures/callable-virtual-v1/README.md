# Scoped callable invocation

[Language contract](https://github.com/atto-lang/atto-spec/blob/9496ccc6229b5aee964b600b022cc8d6f0c0ac8c/language/explicit-invocation-v1.md).
Run `python3 check.py` here to verify the manifest, source digests and
control dependencies. This check alone makes no compiler claim.

Run `python3 check.py --adapter /absolute/path/to/adapter` on a native
backend. The adapter receives only the source path and fresh output path.
Compile the unchanged source and return 0 with an executable at that path.
For a source rejection return 1, leave no executable and emit exactly the
normalized diagnostic category from the manifest on stderr. Map actual
compiler diagnostics independently, never by filename or expected outcome.
Use a different status for unsupported features, tool failures and crashes.
The runner executes all positive controls before testing rejections.

Keep raw compiler diagnostics, toolchain, revision, flags, target and guest
logs with any backend report. Check that signature metadata preserves the
resolved parameter types, modes, result and effects in typed IR. The signature
fixture only checks acceptance. Inspect qualified lookup in the failed
`pkg::value` case. Check formatter round trips preserve both kinds of
`::`. Compare IR, dispatch and allocation with the ordinary baseline
before claiming zero overhead. These checks require separate evidence.
