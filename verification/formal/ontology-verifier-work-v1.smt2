; Local induction lemmas for finite positive certificate verifier work.
; Unbounded integer arithmetic; not a production implementation or physical resource proof.
(set-logic QF_NIA)
(set-option :timeout 10000)
(declare-const cap Int)
(declare-const x Int)
(declare-const y Int)
(declare-const z Int)
(declare-const budget Int)
(declare-const spent Int)
(declare-const cost Int)
(declare-const tail Int)
(assert (and (>= cap 1) (<= cap 1000001) (>= x 0) (>= y 0) (>= z 0)
             (>= budget 0) (>= spent 0) (>= cost 0) (>= tail 0)))
(define-fun clip ((v Int)) Int (ite (> v cap) cap v))
; Saturating addition composes even when exact operands exceed the cap.
(push)
(assert (not (= (clip (+ (clip x) (clip y))) (clip (+ x y)))))
(check-sat)
(pop)
; Saturating multiplication composes, including an empty domain (factor zero).
(push)
(assert (not (= (clip (* (clip x) (clip y))) (clip (* x y)))))
(check-sat)
(pop)
; Prefix recurrence: each prefix has y extensions; visit total includes all prefixes.
; Capped prefix and visit counts preserve the exact saturated recurrence.
(push)
(assert (not (= (clip (+ (clip z) (clip (* (clip x) (clip y)))) )
                (clip (+ z (* x y))))))
(check-sat)
(pop)
; A budget segment followed by its suffix fits iff the sum fits.
; This is the inductive step for any finite sequence of unit charges.
(push)
(assert (not (= (and (<= spent budget) (<= cost (- budget spent))
                       (<= tail (- budget spent cost)))
                (<= (+ spent cost tail) budget))))
(check-sat)
(pop)
; One-unit-short cannot accept a positive complete work requirement.
(push)
(assert (> x 0))
(assert (<= x (- x 1)))
(check-sat)
(pop)
; Exact budget admits each segment and never overdraws, including zero work.
(push)
(assert (= budget (+ spent cost tail)))
(assert (or (> spent budget) (> cost (- budget spent)) (> tail (- budget spent cost))))
(check-sat)
(pop)
; Counter values capped at 1,000,001 fit a signed 32-bit product only after
; widening; a 64-bit intermediate safely accommodates two clipped factors.
(push)
(assert (> (* (clip x) (clip y)) 9223372036854775807))
(check-sat)
(pop)
; Mutation: omitting the root visit undercounts even a zero-variable rule.
(push)
(assert (= x 0))
(assert (= budget x))
(assert (> (+ x 1) budget))
(check-sat)
(pop)
; Mutation: checking each segment against the original budget admits overdraw.
(push)
(assert (and (<= cost budget) (<= tail budget) (> (+ cost tail) budget)))
(check-sat)
(pop)
; Mutation: treating a clipped positive prefix as permanently saturated is
; incorrect after an empty domain; descendants must be zero, not cap.
(push)
(assert (> x cap))
(assert (= y 0))
(assert (not (= (clip x) (clip (* x y)))))
(check-sat)
(pop)
