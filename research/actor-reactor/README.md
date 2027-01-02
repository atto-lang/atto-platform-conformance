# Fixed-output reactor transactions

This independent host oracle exercises the bounded scalar proposal in
[atto-spec #1387](https://github.com/atto-lang/atto-spec/pull/1387).
It does not change the ordinary non-rollback signal batch. Run these commands
from this directory on Linux with Python 3.10+, GNU timeout, rustc and Z3.

```sh
python3 -IB test_epoch_oracle.py -v
rustc --edition=2021 mutations.rs -o /tmp/epoch-mutants
/tmp/epoch-mutants
(cd proofs && z3 diamond.smt2)
```

The original suite must pass. Each isolated source mutation must run the full
suite and trigger at least one failed assertion. The harness records every
replacement of the committed snapshot, including a temporary write reverted
before return. See [proofs](proofs/README.md) for the expected solver answers.

Inputs are distinct by construction in a Python dictionary. A source adapter
must reject duplicates before conversion. Only exact signed 64-bit integers
are allowed. Callback bodies are trusted host functions and must check
intermediate arithmetic themselves. The host checks each returned value,
counts callback invocations for the node budget and samples cancellation at
node boundaries and immediately before commit. It cannot interrupt arbitrary
Python or certify guest purity. Candidate storage is private to one writer.
The test observer holds history for assertions only.

The scalar reference admits at most 256 total nodes and 1,024 operand slots.
Repeated arguments cost separate slots but share an ordering edge. The version
of every changed value advances once, independently of the transaction epoch.
A delay sees its seed at initialization and the last commit thereafter.
The ordered output tuple and all versions belong to the same frozen snapshot.
There is no guest scheduler, mailbox, concurrent read barrier or transport here.
