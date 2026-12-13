; Atto RELIABLE settlement: arbitrary finite fan-out reference model.
; Progress is conditional on actual claimed writes/revocations completing.
; No proof of scheduler fairness, atomic fence implementation, or guest code.
(set-logic QF_LIA)
(declare-const N Int)
(declare-const p Int) ; pending
(declare-const c Int) ; claimed
(declare-const r Int) ; revoking
(declare-const a Int) ; admitted
(declare-const v Int) ; revoked
(declare-const f Int) ; failed
(declare-const intent Int) ; 0 none, 1 cancel, 2 failure
(declare-const published Bool)
(declare-const notified Bool)
(declare-const op Int)
(define-fun inv () Bool
 (and (> N 0) (>= p 0) (>= c 0) (>= r 0) (>= a 0) (>= v 0) (>= f 0)
      (= (+ p c r a v f) N) (<= 0 intent) (<= intent 2)
      (=> (= intent 0) (= (+ r v f) 0))
      (=> published (= (+ p c r) 0)) (=> notified published)))
(define-fun enabled () Bool
 (or (and (not published)
   (or (and (= op 0) (= intent 0) (> p 0))
       (and (= op 1) (> intent 0) (> p 0))
       (and (= op 2) (> r 0))
       (and (= op 3) (> c 0))
       (and (= op 4) (> c 0))
       (and (= op 5) (= intent 0))
       (and (= op 6) (= (+ p c r) 0))))
     (and (= op 7) published (not notified))))
(define-fun pn () Int (- p (ite (or (= op 0) (= op 1)) 1 0)))
(define-fun cn () Int (+ c (ite (= op 0) 1 0) (- (ite (or (= op 3) (= op 4)) 1 0))))
(define-fun rn () Int (+ r (ite (= op 1) 1 0) (- (ite (= op 2) 1 0))))
(define-fun an () Int (+ a (ite (= op 3) 1 0)))
(define-fun vn () Int (+ v (ite (= op 2) 1 0)))
(define-fun fn () Int (+ f (ite (= op 4) 1 0)))
(define-fun inext () Int (ite (= intent 0) (ite (= op 4) 2 (ite (= op 5) 1 0)) intent))
(define-fun pubn () Bool (or published (= op 6)))
(define-fun notn () Bool (or notified (= op 7)))
; Weight pending children by two steps, claimed/revoking by one.
; Include one optional intent selection, publication, notification.
(define-fun rank () Int (+ (* 2 p) c r (ite (and (= intent 0) (not published)) 1 0) (ite published 0 1) (ite notified 0 1)))
(define-fun rankn () Int (+ (* 2 pn) cn rn (ite (and (= inext 0) (not pubn)) 1 0) (ite pubn 0 1) (ite notn 0 1)))
; 1. Full inductive state invariant, including observer order.
(push)
(assert inv) (assert enabled)
(assert (not (and (>= pn 0) (>= cn 0) (>= rn 0) (>= an 0) (>= vn 0) (>= fn 0)
 (= (+ pn cn rn an vn fn) N) (<= 0 inext) (<= inext 2)
 (=> (= inext 0) (= (+ rn vn fn) 0))
 (=> pubn (= (+ pn cn rn) 0)) (=> notn pubn))))
(check-sat)
(pop)
; 2. Rank is nonnegative.
(push) (assert inv) (assert (< rank 0)) (check-sat) (pop)
; 3. Every enabled effective step strictly decreases the rank.
(push) (assert inv) (assert enabled) (assert (>= rankn rank)) (check-sat) (pop)
; 4. Rank is zero iff observer notified.
(push) (assert inv) (assert (not (= (= rank 0) notified))) (check-sat) (pop)
; 5. No abstract nonterminal deadlock: at least one operation enabled.
(push)
(assert inv) (assert (not notified))
(assert (not (or (and (not published) (= intent 0) (> p 0))
 (and (not published) (> intent 0) (> p 0))
 (and (not published) (> r 0)) (and (not published) (> c 0))
 (and (not published) (= intent 0)) (and (not published) (= (+ p c r) 0))
 (and published (not notified)))))
(check-sat) (pop)
; 6. No operation after notification.
(push) (assert inv) (assert notified) (assert enabled) (check-sat) (pop)
; 7. Initial rank <= 2N+3; more tightly no reachable rank exceeds this bound.
(push) (assert inv) (assert (> rank (+ (* 2 N) 3))) (check-sat) (pop)
; 8. Cancellation cannot manufacture an admitted write.
(push) (assert inv) (assert enabled) (assert (= op 5)) (assert (not (= an a))) (check-sat) (pop)
; 9. Negative control: revocation stutter may preserve rank indefinitely.
(push) (assert inv) (assert (> r 0)) (assert (not published)) (check-sat) (pop)
; 10. Nonvacuity: cancellation can win after all children admitted, before publication.
(push) (assert inv) (assert enabled) (assert (= op 5)) (assert (= a N)) (check-sat) (pop)
; 11. Nonvacuity: partial failure can progress to publish, then notify.
(push) (assert inv) (assert enabled) (assert (= op 6)) (assert (= intent 2)) (assert (> a 0)) (assert (> f 0)) (check-sat) (pop)
; 12. Negative control: absent publication guard, an observer could be notified too early.
(push) (assert inv) (assert (not published)) (assert (> p 0)) (check-sat) (pop)
