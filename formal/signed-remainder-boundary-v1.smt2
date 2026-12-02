(set-logic QF_BV)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(define-fun zero () (_ BitVec 64) (_ bv0 64))
(define-fun negone () (_ BitVec 64) (bvnot zero))
(define-fun minval () (_ BitVec 64) #x8000000000000000)
(define-fun admitted () Bool (distinct b zero))
(define-fun guarded-rem () (_ BitVec 64) (ite (= b negone) zero (bvsrem a b)))
; The -1 fast path is extensionally correct for every signed i64 dividend.
(push)(assert (distinct (bvsrem a negone) zero))(check-sat)(pop)
; Every admitted division except -1 uses the original signed remainder.
(push)(assert admitted)(assert (distinct b negone))(assert (distinct guarded-rem (bvsrem a b)))(check-sat)(pop)
; The min / -1 edge is admitted with zero result.
(push)(assert (= a minval))(assert (= b negone))(assert (not (and admitted (= guarded-rem zero))))(check-sat)(pop)
; Division by zero must not be admitted.
(push)(assert (= b zero))(assert admitted)(check-sat)(pop)
; Positive unit divisor always yields zero.
(push)(assert (distinct (bvsrem a (_ bv1 64)) zero))(check-sat)(pop)
; The old overflow-denial rule disagrees for MIN / -1.
(push)(assert (= a minval))(assert (= b negone))(assert admitted)(assert (not (and admitted (not (and (= a minval) (= b negone))))))(check-sat)(pop)
; A floor/modulus substitution gives a different signed negative remainder.
(push)(assert (= a #xfffffffffffffffb))(assert (= b (_ bv3 64)))(assert (distinct (bvsmod a b) (bvsrem a b)))(check-sat)(pop)
; Admitting divisor zero is an observable mutation.
(push)(assert (= b zero))(assert (not admitted))(check-sat)(pop)
