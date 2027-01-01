; Two-element nominal X and Y domains; arbitrary three binary relations.
; Compare independent Boolean matrix formulas with typed grounding.
; This is a bounded abstract model, not evaluator implementation refinement.
(set-logic QF_BV)
(declare-const e (_ BitVec 4))
(declare-const f (_ BitVec 4))
(declare-const d (_ BitVec 4))
(declare-const x (_ BitVec 1))
(define-fun row ((m (_ BitVec 4)) (i (_ BitVec 1)) (j (_ BitVec 1))) Bool
  (not (= (bvand m (bvshl #x1 ((_ zero_extend 2) (concat i j)))) #x0)))
(define-fun diag () (_ BitVec 2) (concat ((_ extract 3 3) d) ((_ extract 0 0) d)))
; Independent two-row dot products for e(X,Y) and f(Y,X).
(define-fun mutual0 () Bool (or (and (= ((_ extract 0 0) e) #b1) (= ((_ extract 0 0) f) #b1)) (and (= ((_ extract 1 1) e) #b1) (= ((_ extract 2 2) f) #b1))))
(define-fun mutual1 () Bool (or (and (= ((_ extract 2 2) e) #b1) (= ((_ extract 1 1) f) #b1)) (and (= ((_ extract 3 3) e) #b1) (= ((_ extract 3 3) f) #b1))))
(define-fun mut () (_ BitVec 2) (concat (ite mutual1 #b1 #b0) (ite mutual0 #b1 #b0)))
(define-fun proj () (_ BitVec 2) (concat (ite (= ((_ extract 3 2) e) #b00) #b0 #b1) (ite (= ((_ extract 1 0) e) #b00) #b0 #b1)))
(define-fun has ((m (_ BitVec 2)) (i (_ BitVec 1))) Bool (not (= (bvand m (bvshl #b01 ((_ zero_extend 1) i))) #b00)))
(define-fun ground-mut ((i (_ BitVec 1))) Bool (or (and (row e i #b0) (row f #b0 i)) (and (row e i #b1) (row f #b1 i))))
(define-fun hit () Bool (or (and (= ((_ extract 0 0) e) #b1) (= ((_ extract 1 1) f) #b1)) (and (= ((_ extract 1 1) e) #b1) (= ((_ extract 3 3) f) #b1))))
; Repeated variable in one atom enforces equality.
(push)
(assert (not (= (has diag x) (row d x x))))
(check-sat)
(pop)
; Cross-premise repeated variable enforces a common witness.
(push)
(assert (not (= (has mut x) (ground-mut x))))
(check-sat)
(pop)
; Literal endpoints and body-only witness.
(push)
(assert (not (= hit (or (and (row e #b0 #b0) (row f #b0 #b1)) (and (row e #b0 #b1) (row f #b1 #b1))))))
(check-sat)
(pop)
; Duplicating a premise does not alter existential projection.
(push)
(assert (not (= (has proj x) (or (and (row e x #b0) (row e x #b0)) (and (row e x #b1) (row e x #b1))))))
(check-sat)
(pop)
; Dependent rule joins derived unary relations on the same x.
(push)
(assert (not (= (has (bvand diag mut) x) (and (row d x x) (ground-mut x)))))
(check-sat)
(pop)
; Mutant: treating repeated variables as independent.
(push)
(assert (not (row d x x)))
(assert (or (row d x #b0) (row d x #b1)))
(check-sat)
(pop)
; Mutant: independent existential witnesses across two premises.
(push)
(assert (not (ground-mut x)))
(assert (and (or (row e x #b0) (row e x #b1)) (or (row f #b0 x) (row f #b1 x))))
(check-sat)
(pop)
; Mutant: ignoring literal endpoint in the second premise.
(push)
(assert (not hit))
(assert (ground-mut #b0))
(check-sat)
(pop)
