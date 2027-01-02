# Reversible counter differential check

Run Python 3 on a fresh directory containing one binary trace per target.
Use the scripts in atto-formal-verification/experiments/rir1, including
counter-kernels.md and counter-traces.md. Require a successful producer exit,
record the source commit and toolchain externally and retain only that run's
outputs. This tool verifies values alone. It cannot establish how the files
were produced or certify guest compilation.

```sh
python3 test_compare.py
python3 compare.py "$directory" --require c java net js js-wasm
python3 compare.py "$directory"
```

The last command requires all 21 compiler candidates in the current
atto-source.* inventory. This is a gap report until all required traces exist.
Mini is eligible only for the pure transition, never actor dispatch.
Wasmtime is tracked as an execution host. Add new compiler repositories to
COMPILERS when onboarding them. An explicit subset only narrows the missing
file check. Corrupt, unexpected or misnamed trace files still fail.

Name each file after the repository suffix with extension .trace. Use separate
names for additional paths. Never relabel a host reference as compiler output.

| File | Producer |
| --- | --- |
| c.trace | C11 emitter with direct counter driver |
| java.trace / java-native.trace | generated Java on JVM / GraalVM Native Image |
| net.trace / net-native.trace | generated C# on CLR / Native AOT |
| js.trace / js-wasm.trace | JavaScript mailbox with ESM / checked Wasm |
| llvm.trace | LLVM emitter with LLVM mailbox |
| forge.trace / forge-llvm.trace | direct Forge emitter / shared LLVM object on Forge mailbox |
| rs-host.trace | Rust mailbox using host arithmetic |
| wasmtime.trace | Wasmtime host |

The original mailbox-counter.sh uses temporary names. Map direct to forge,
forge to forge-llvm, rust to rs-host and wasm to js-wasm before comparison.
Each expected trace consists of 1,000,000 forward and 1,000,000 recovery
little-endian 64-bit words. Python computes the full reference independently,
including wrapping arithmetic and both endpoint invariants. Missing means no
trace supplied for this invocation. A match covers this schedule only.
