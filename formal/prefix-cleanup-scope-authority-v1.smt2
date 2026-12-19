; Abstract prefix cleanup registration authorization (spec #391).
; Two invocation-local cleanup stacks, arbitrary finite capacity and depth.
; Capture success is a checked input. No compiler refinement or runtime liveness claim.
(set-logic QF_LIA)
(declare-const owner Int)
(declare-const target Int)
(declare-const form Int) ; 0 prefix statement, 1 input-first stage, 2 value position
(declare-const d0 Int)
(declare-const d1 Int)
(declare-const cap Int)
(declare-const checked Bool)
(declare-const captured Bool)
(declare-const open Bool)
(assert (and (<= 0 owner 1) (<= 0 target 1) (<= 0 form 2)
             (>= cap 1) (<= 0 d0 cap) (<= 0 d1 cap)))
(define-fun depth () Int (ite (= target 0) d0 d1))
(define-fun admit () Bool
  (and (= form 0) (= owner target) checked captured open (< depth cap)))
(define-fun n0 () Int (ite (and admit (= target 0)) (+ d0 1) d0))
(define-fun n1 () Int (ite (and admit (= target 1)) (+ d1 1) d1))
(define-fun changed () Bool (or (distinct n0 d0) (distinct n1 d1)))
; 1. Input-first or value-position syntax cannot publish a record.
(push) (assert (and (distinct form 0) admit)) (check-sat) (pop)
; 2. No ambient authority to register in another invocation.
(push) (assert (and (distinct owner target) admit)) (check-sat) (pop)
; 3. An unchecked handler cannot publish.
(push) (assert (and (not checked) admit)) (check-sat) (pop)
; 4. Failed or partial capture cannot publish.
(push) (assert (and (not captured) admit)) (check-sat) (pop)
; 5. A closed invocation cannot register.
(push) (assert (and (not open) admit)) (check-sat) (pop)
; 6. A full stack cannot publish another record.
(push) (assert (and (= depth cap) admit)) (check-sat) (pop)
; 7. Admission preserves both depth bounds.
(push) (assert (or (< n0 0) (> n0 cap) (< n1 0) (> n1 cap))) (check-sat) (pop)
; 8. A denied operation is atomic with respect to both existing stacks.
(push) (assert (and (not admit) changed)) (check-sat) (pop)
; 9. Successful publication increments exactly one stack.
(push) (assert (and admit (or (distinct (+ n0 n1) (+ d0 d1 1))
  (and (= target 0) (distinct n1 d1)) (and (= target 1) (distinct n0 d0)))))
(check-sat) (pop)
; Nonvacuity: either invocation may publish its own checked prefix registration.
(push) (assert (and admit (= owner 0))) (check-sat) (pop)
(push) (assert (and admit (= owner 1))) (check-sat) (pop)
