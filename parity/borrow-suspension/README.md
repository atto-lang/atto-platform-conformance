# Borrowed calls and suspension

Compile the sixteen standalone programs in `fixtures/` with each demo compiler.
Use each file as an entry point. They deliberately share declaration names.

| Expected result | Cases |
| --- | --- |
| Return 42 | Read implicitly or with `borrow!`, then transfer ownership with `take!` |
| Return 42 | Retain an independent integer across a timer or a task join |
| Return 42 | Move the input into a suspending helper and await its result |
| Return 42 | Move a local value, then use an independent owner after a loop or in a handler |
| Reject | Move an outer value, then reuse it after a break or in a handler |
| Reject | Read after move, or borrow and move the same owner in one call |
| Reject | Keep using a borrowed view across a timer or task join |
| Reject | Use a borrowed view on the exit from a suspended loop or in an exception handler |
| Reject | Save a helper future that borrows its input, then move that input |

## Compile and run

Build the drivers and their runtimes at recorded revisions. Set `CP` to the
Java compiler classpath and `NET`, `LLVM` and `CRANELIFT` to the respective
checkout paths. Configure the adapters for the local platform and record their
binary paths, source revisions, runtime revisions and flags with the results.
For the native adapters use matching builds for
`ATTO_LLVM_NOMINAL_COMPILER`, `ATTO_LLVM_SOURCE_RUNTIME`,
`ATTO_CRANELIFT_REPLAY_COMPILER_BINARY` and `ATTO_CRANELIFT_REPLAY_RUNTIME_ROOT`.
Set the Cranelift compiler and runtime SHA variables to match those checkouts.

From this directory run each command separately.

```sh
python3 -B check.py java -- java --enable-native-access=ALL-UNNAMED -cp "$CP" dev.oreslang.launcher.OresMain --platform=server
python3 -B check.py net -- python3 "$NET/verification/run-native-source.py" --platform=server
python3 -B check.py llvm -- python3 "$LLVM/scripts/replay-native-nominal-source.py" --platform=cli
python3 -B check.py cranelift -- python3 "$CRANELIFT/scripts/replay-cranelift-native.py" --platform=cli
```

The driver runs `--check` first. A negative case needs status 1 and its
expected diagnostic on stderr. For each positive the driver also runs the
guest and requires exit 42. JSON output includes fixture digests and all
captured statuses. Compare digests across runs. Rejection here covers the
check path only. Verify rejection during emission and absence of artifacts
separately in each compiler. This suite does not establish general safety,
AOT mode or parity of every callable signature.

## Independent Rust comparison

Use a clean Java checkout, its compiled classpath and a separately built
`atto-borrow-conform` binary from `atto-borrow-checker.rs`. Pin and check those
builds externally. The script reads the checkout SHA but cannot authenticate
the classpath or verifier binary.

```sh
python3 -B replay_java_mir.py --compiler "$JAVA_COMPILER" --classpath "$CP" \
  --verifier "$VERIFIER" --out "$NEW_REPORT_DIRECTORY"
```

The inventory enumerates the simple top-level declarations in these files
independently of the Java exporter. It is specific to this fixture layout.
It checks function coverage only. It cannot prove that every operation in
each function was exported. Each report goes through Rust `cross-check` with
`--require-agreement --require-mir --source-inventory`. Missing graphs or
incomplete evidence make the overall command fail. Inspect each inventory,
JSONL export and log to distinguish an unavailable graph from a disagreement.

Rust at `de0f9cb7d1` agreed with Java `35917e603c` on all 15
functions in nine files, including two live-loan rejections at suspension.
Six loop and handler files lack complete graphs. The deferred call fails
earlier in the type checker. The strict command exits 1 on those revisions.
Other backends are outside the scope of this Java export check.

Run `python3 -B -m unittest -v test_check` for the harness unit tests. CI runs
those host tests. Guest execution and Rust comparison need the external builds.
