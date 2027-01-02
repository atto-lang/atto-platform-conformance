# Synthetic compiler-engineering model evaluation: formal obligations

Companion to the model-engineering benchmark, separate from #16's compiler performance measurements. These source-free SMT checks cover abstract worklist membership/rank and signed i32 range/low-word/exception-guard obligations. They do not prove the actual Rust candidate or any Atto compiler. No model/API results or performance claims.

Run `bash benchmark/model-engineering/formal/replay.sh` with Z3 installed. Locally executed through libz3: graph 3 UNSAT + 2 SAT controls, arithmetic 4 UNSAT + 2 SAT controls. Git blob readback matches locally executed models: graph 9a2b23007c189213cab5ecc9bf28c0d376e23c8c; arithmetic c9baec6f2e2509a7fe8dc24d1f34b397dfe39048. CLI replay and hosted CI remain unexecuted. Multiplication and complete division correctness not claimed.

For real guest parity reuse the shared conformance corpus and backend-owned adapters. Bind receipts to exact source digest, spec revision, compiler commit/tree, target, mode, output/diagnostic, artifact and executed build/test steps. Keep host algorithm tests, abstract proofs, interpreted guests and AOT guests separate. No private source exports are authorized. All backend qualifications remain NOT_EXECUTED for this new synthetic suite.
