; Two distinct recoverable error origins. State 0=absent,1=pending,2=handled.
; Abstract atomic transition, not source compiler refinement.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const b Int)
(declare-const op Int)
(define-fun valid ((s Int)) Bool (and (<= 0 s) (<= s 2)))
(define-fun step ((s Int) (action Int)) Int (ite (and (= action 1) (= s 0)) 1 (ite (and (= action 2) (= s 1)) 2 s)))
(define-fun na () Int (step a op))
(define-fun nb () Int b)
(define-fun accept ((x Int) (y Int)) Bool (and (not (= x 1)) (not (= y 1))))
; Inductive state domain.
(push)
(assert (and (valid a) (valid b) (<= 0 op) (<= op 2)))
(assert (not (and (valid na) (valid nb))))
(check-sat)
(pop)
; Only explicit handling may discharge a pending origin.
(push)
(assert (and (= a 1) (not (= op 2)) (not (= na 1))))
(check-sat)
(pop)
; Handling one origin cannot discharge another pending origin.
(push)
(assert (and (= b 1) (= op 2) (accept na nb)))
(check-sat)
(pop)
; A fresh origin cannot be lost at a normal exit.
(push)
(assert (and (= a 0) (= op 1) (accept na nb)))
(check-sat)
(pop)
; Mutant: treating any handled origin as sufficient admits an escape.
(push)
(assert (and (= a 1) (= b 1) (= op 2) (= na 2) (not (accept na nb))))
(check-sat)
(pop)
; Positive control: both origins settled.
(push)
(assert (and (= a 1) (= b 2) (= op 2) (accept na nb)))
(check-sat)
(pop)
