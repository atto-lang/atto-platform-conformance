# Bounded signal guest cases

Run `python3 tools/reactive_signals.py ../atto-spec` to materialize the
150 independent cases from the pinned specification and two demanded
overflow checks. Source is unchanged except for the specified edits.
These are inputs and expectations only. Loading them gives no pass verdict.

For each rejection require a diagnostic and no emitted code. For each
admitted case run fresh compiled code and compare the exact signed result.
Overflow must fail before a value is printed. Record backend, revision,
case ID and mode separately. A shared parser does not establish execution.
Keep static extraction distinct from a linked library or a dynamic graph.
A batch delays effects without rollback. A transaction has separate staging
and failure semantics. Scope support in this subset does not establish
allocator reclamation, suspended waits or actor isolation.

## JVM execution profiles

Use a clean compiler checkout and run Maven compile and dependency:build-classpath
with `-Dmdep.outputFile=target/shared-stdlib-classpath`. From the compiler root run
`node ../atto-platform-conformance/tools/reactive_jvm.mjs MODE ../atto-spec`.
The spec checkout must contain the commit in `tools/reactive_signals.py`.
Use `inventory` to compare the exact 152 inputs and expectations against
that independent loader before adding the three library programs.

* `direct` calls StaticNominalAotCompiler once per input. Only compiled guest
  classes and runtime support enter the JAR. It runs with -Xint before the
  default JVM. Add `--native-image` for the same diamond JAR with no fallback.
* `truffle` uses the Graal OresMain launcher with the interpreter explicitly
  selected. `truffle-native` and `truffle-hybrid` require the matching packaged
  runtime under target. None of these modes counts as direct guest AOT.
  Permitting optimization alone gives no proof that a particular tree compiled.

The runner compares observable process statuses for the small integer results
in this corpus. Values outside the portable range need a separate result ABI.
The three extra library guests exercise real imports from core, alloc and std.
They exercise policy functions only. Allocation, concurrency, waiters and
dynamic graphs need their own execution evidence. The per-case log is a test
record, not a release approval.
