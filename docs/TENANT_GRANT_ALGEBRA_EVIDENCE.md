# Tenant grant algebra: host-only proof

For an already-normalized permission-atom universe, the candidate effective grant is the intersection of the parent grant, requested atoms and an applicable ceiling. Applying another ceiling cannot expand authority. This is a mathematical reference, not a new permission syntax or a production permission broker.

Executed locally on 2026-12-12 using libZ3 4.13.3.0: tests/tenant-grant-algebra.smt2, Git blob e55ac44530eb890d24aa11a031ce0c62a8e2979c. Five negated properties returned UNSAT (attenuation, composition, monotonic narrowing, absorbing deny-all, idempotence); the nonempty grant witness returned SAT. Domain: all 64-bit masks. No claim of verified parser, canonical scope resolution, flags-2-env integration, host call enforcement, lifecycle revocation, races, or actual I/O follows.

Backend qualification: LLVM, Java, .NET, Rust, Cranelift, Forge, Wasm, Wasmtime and JavaScript should refine the same grant relation using their existing permission contracts. Require compiled guest positive/negative tests and independent host observations; unsupported permission semantics must remain explicitly unsupported. Related conformance issues #107 and #128. All production backend execution status for this new contract: NOT_EXECUTED. Source-owned CI validates only the solver result sequence. No cross-organization source export.
