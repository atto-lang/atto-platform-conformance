# Signed remainder boundary model

The checked signed i64 remainder operation admits nonzero divisors and returns zero for divisor -1, including the minimum dividend. Unlike division, this remainder does not overflow at that boundary. A zero divisor must be rejected. The SMT model verifies five abstract obligations and three mutation witnesses; it uses SMT-LIB signed remainder as the reference and does not establish production lowering, evaluation order, trap transport, or allocation behavior. The separate Node model exhaustively compares 65,280 admitted signed 8-bit operand pairs against truncating division and checks 256 zero-divisor rejections, one minimum/-1 case, and 31,231 differences from floor-modulo substitution.

Local execution: Z3 4.13.3.0 returned five UNSAT and three SAT; Node 22.16.0 returned the expected counts. Backend guest tests, exact integrated-tree CI and independent review remain required.

Independent i64 differential model: restoring-division oracle uses shifts, comparisons and subtraction, with no division or remainder operators. Node 22.16.0 executed 289 boundary pairs and 4,096 deterministic generated pairs: 4,368 accepted, 17 zero-divisor denials. This is a host arithmetic model only, not actual Atto guest execution.
