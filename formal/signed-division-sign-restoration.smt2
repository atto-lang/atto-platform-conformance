; Abstract integer sign restoration after unsigned division, not compiler refinement.
(set-logic QF_NIA)
(declare-const a Int)
(declare-const b Int)
(declare-const q Int)
(declare-const r Int)
(define-fun lo () Int (- 9223372036854775808))
(define-fun hi () Int 9223372036854775807)
(define-fun abs ((x Int)) Int (ite (< x 0) (- x) x))
(define-fun inI64 ((x Int)) Bool (and (<= lo x) (<= x hi)))
(assert (inI64 a))
(assert (inI64 b))
(assert (distinct b 0))
(assert (>= q 0))
(assert (and (>= r 0) (< r (abs b))))
(assert (= (abs a) (+ (* q (abs b)) r)))
(define-fun sq () Int (ite (xor (< a 0) (< b 0)) (- q) q))
(define-fun sr () Int (ite (< a 0) (- r) r))
; Reconstruction over mathematical integers, even for the overflowing quotient.
(push)(assert (distinct a (+ (* sq b) sr)))(check-sat)(pop)
; Remainder magnitude is strictly less than divisor magnitude.
(push)(assert (>= (abs sr) (abs b)))(check-sat)(pop)
; Nonzero remainder has dividend sign.
(push)(assert (distinct sr 0))(assert (xor (< sr 0) (< a 0)))(check-sat)(pop)
; Remainder always fits signed i64.
(push)(assert (not (inI64 sr)))(check-sat)(pop)
; The only unrepresentable quotient is MIN divided by -1.
(push)(assert (distinct (not (inI64 sq)) (and (= a lo) (= b (- 1)))))(check-sat)(pop)
; Mutation: remainder sign follows divisor instead of dividend.
(push)(assert (= a (- 7)))(assert (= b 3))(assert (distinct sr (ite (< b 0) (- r) r)))(check-sat)(pop)
; Mutation: quotient sign follows dividend only.
(push)(assert (= a 7))(assert (= b (- 3)))(assert (distinct sq (ite (< a 0) (- q) q)))(check-sat)(pop)
