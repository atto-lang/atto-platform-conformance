# Joint weighted cleanup conservation reference

This model extends the single-owner cleanup ticket epoch and cancellation-quiescence references with two independently outstanding cleanup tickets, unequal resource charges and a separate physical reclaim event. It complements #1266 (single-slot continuation pin), not a replacement. The issuer is an abstract trusted owner; callbacks are atomic inputs. Cancellation and quiescence retain the charge. Only matching epoch/ticket in the quiescent state can reclaim and retire once. Publication requires both tickets retired and zero charge. Restart advances the bounded epoch. The reference enumerates all states for the declared finite domain and checks eight deliberate faulty transition variants. It does not prove scheduling fairness, memory ordering, authentication, unbounded counters or actual physical reclamation.

Compiler and VM refinement must emit independently observed registration, issue, cancel, quiescence, physical reclamation and retirement events with exact execution generation and ticket identity. The language contract belongs to atto-spec, shared guest fixture/receipt validation here, VM ABI in Volucro tenant-spec and actual host reclaim in tenant-vm.rs. No additional repository required. No private VM source or trace is included. Backend coverage remains NOT_EXECUTED.

Run `node formal/joint-weighted-cleanup-conservation-v1.mjs`.

## Symbolic induction

The companion SMT-LIB model at `verification/formal/joint-weighted-cleanup-induction-v1.smt2` proves inductive safety for arbitrary transition-sequence length, two resource slots, arbitrary positive weights whose sum fits unsigned 64-bit, and nonwrapping epochs. Integer arithmetic is an abstraction of checked machine arithmetic; no claim of bit-vector/compiler refinement or arbitrary slot count. Nine UNSAT safety obligations, six SAT transition witnesses and four SAT negative controls are required. The finite JavaScript reference remains independently executed; no runtime or guest execution is implied.
