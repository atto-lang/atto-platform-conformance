# Atomic capacity certificate v1 (MODEL_ONLY)

This is a candidate shared certificate checker for the restricted progress profile from
[atto-spec #732](https://github.com/atto-lang/atto-spec/pull/732) and
[formal verification #106](https://github.com/atto-lang/atto-formal-verification/pull/106).
It does not certify a compiler, guest, or runtime.

## Input boundary

A verifier takes two distinct JSON objects: externally supplied, independently authenticated typed facts, and a rank certificate. The certificate cannot supply or replace the facts. Facts identify the closed finite DAG profile, finite capacities, tasks, prerequisite settlement edges, and atomic resource bundles. The facts must be complete and independently checked against typed MIR; the current model checker cannot establish that property. The profile name is an assumption, not evidence that a region is closed, has no external effects, holds no resources while waiting, or performs atomic acquisition. Those preconditions require separately checked compiler and runtime facts. At most 64 tasks and resources are admitted in this bounded format. No alternative waits, dynamic capacity, cancellation, partial bundle acquisition, external dependencies, or machine-integer overflow proof is modeled.

The certificate is a total mapping of the exact task IDs to integer ranks in [0,N). Every prerequisite must have a strictly smaller rank. Ranks may tie only for incomparable tasks. Each bundle must fit the declared free capacity. Duplicate, absent, malformed, unknown, and out-of-domain IDs, edges, resources, ranks, and infeasible demands fail closed. Certificate validity never upgrades source, host, or compiled-guest evidence.

## Conditional theorem

For a finite acyclic prerequisite graph with feasible bundles, assume a task acquires its whole bundle only after all its prerequisites settle, and then settles and releases without an additional dependency. Any holding task can settle; if none holds a bundle, a minimal remaining task has no unfinished prerequisite and its bundle fits the available capacity. Thus no reachable nonterminal state is stuck in this restricted abstract machine. Each actual modeled phase transition advances a task from unstarted to holding to settled, giving an upper bound of 2N transitions to terminal settlement. This bound excludes arbitrary scheduler stutter and internal work, wall-clock time, cancellations, external effects and non-settling task bodies. The theorem does not prove that an actual scheduler takes an enabled step.

The reference test enumerates all 64 three-task directed graphs and all 1,728 bounded rank assignments, comparing existence of an accepted certificate to independent topological elimination. It also checks 20 invalid input controls. The acceptance count is 123 assignments across 25 DAGs. This is model-only bounded evidence. Run `node --test tests/capacity-certificate-v1.test.mjs` on the exact source tree. No implementation parity is implied.

## Typed Rust consumer

`capacity_certificate_v1.rs` is a standalone standard-library typed implementation for already-decoded inputs. It independently validates rank coverage, prerequisite edges, feasible bundles and the same bounded integer domain (maximum 2^53-1), without making a claim about JSON decoding or authentication. Its test uses reachability closure instead of the JavaScript topological-elimination oracle, compares every assignment's verdict to the explicit rank predicate and checks 20 typed negative controls plus the 64/65-task boundary. JSON-only invalid forms (unknown fields, fractional/negative numbers) must be rejected at the decoding boundary; they are unrepresentable by these typed inputs. This is not compiler integration. Exact-head replay pending.
