# Original model evaluator qualification

Preserves the five exact Rust blobs from the existing v0.8 benchmark package: evaluator, trusted reference and three negative controls. Does not import any private compiler source or model-generated code. Independent from the stacked SMT suite (#19–24).

Seven groups: 676 arithmetic boundary comparisons, 98,304 error graph comparisons, 4,096 invalidation comparisons, 2 long-chain assertions, 16,384 generated arithmetic comparisons, 1,024 generated graph comparisons, 4 empty/branching assertions. Total 120,490 per profile. Run reference under debug and optimized builds with overflow checks; each of three semantic mutants must compile and fail its intended equality assertion. A timeout or compilation error is not a detected mutant. No untrusted candidates run in this workflow.

Hosted exact-head execution pending. These are finite algorithm/reference tests, not GLM results, actual Atto compiler guest execution, formal implementation refinement or backend parity. Do not promote until the recorded job actually runs and independent review is complete.
