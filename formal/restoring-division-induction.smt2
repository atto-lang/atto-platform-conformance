; Mathematical induction for unsigned restoring division; not implementation refinement.
(set-logic QF_NIA)
(declare-const d Int)
(declare-const p Int)
(declare-const q Int)
(declare-const r Int)
(declare-const b Int)
(assert (> d 0))
(assert (>= q 0))
(assert (and (>= r 0) (< r d)))
(assert (= p (+ (* q d) r)))
(assert (or (= b 0) (= b 1)))
(define-fun t () Int (+ (* 2 r) b))
(define-fun carry () Int (ite (>= t d) 1 0))
(define-fun qnext () Int (+ (* 2 q) carry))
(define-fun rnext () Int (- t (* carry d)))
(define-fun pnext () Int (+ (* 2 p) b))
; Base case: zero processed bits gives zero quotient and remainder.
(push)(assert (not (and (= 0 (+ (* 0 d) 0)) (>= 0 0) (< 0 d))))(check-sat)(pop)
; Preservation: quotient/remainder reconstruction.
(push)(assert (distinct pnext (+ (* qnext d) rnext)))(check-sat)(pop)
; Preservation: nonnegative quotient and canonical remainder bounds.
(push)(assert (not (and (>= qnext 0) (>= rnext 0) (< rnext d))))(check-sat)(pop)
; One subtraction always suffices.
(push)(assert (>= t (* 2 d)))(check-sat)(pop)
; A carry computed with > rather than >= misses exact multiples.
(push)(assert (= t d))(assert (>= (- t (* (ite (> t d) 1 0) d)) d))(check-sat)(pop)
; Failing to advance the quotient on carry breaks reconstruction.
(push)(assert (= carry 1))(assert (distinct pnext (+ (* (* 2 q) d) rnext)))(check-sat)(pop)
