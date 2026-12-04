; Crash-safe issuer reservation, abstract serialized durable store.
; D is durable high-water mark, P ghost maximum ever published,
; R a volatile unpublished reservation, zero means none.
; Crash discards R but cannot roll back D. Publish once, after durability.
; Assumes a single exclusive allocator, atomic durable commit, no rollback,
; and truthful restart reads. Not a filesystem or concurrent runtime proof.
(set-logic QF_LIA)
(set-option :timeout 10000)
(declare-const cap Int)
(declare-const d Int)
(declare-const p Int)
(declare-const r Int)
(declare-const op Int) ; 0 durable reserve, 1 publish, 2 crash, other stutter
(declare-const historical Int)
(assert (> cap 0))
(define-fun inv ((dd Int) (pp Int) (rr Int)) Bool
  (and (<= 0 pp dd cap)
       (or (= rr 0) (and (= rr dd) (> rr pp)))))
(define-fun reserve () Bool (and (= op 0) (= r 0) (< d cap)))
(define-fun publish () Bool (and (= op 1) (> r 0)))
(define-fun crash () Bool (= op 2))
(define-fun nd () Int (ite reserve (+ d 1) d))
(define-fun np () Int (ite publish r p))
(define-fun nr () Int (ite reserve (+ d 1) (ite (or publish crash) 0 r)))
; Initial state.
(push)
(assert (not (inv 0 0 0)))
(check-sat)
(pop)
(assert (inv d p r))
; Inductive preservation of durable/published/reserved ordering.
(push)
(assert (not (inv nd np nr)))
(check-sat)
(pop)
; Durable frontier cannot decrease or overflow.
(push)
(assert (not (<= d nd cap)))
(check-sat)
(pop)
; Published frontier is monotonic.
(push)
(assert (< np p))
(check-sat)
(pop)
; Publication cannot reuse any historical identity.
(push)
(assert publish) (assert (<= 1 historical p))
(assert (= r historical))
(check-sat)
(pop)
; Publication requires an already durable reservation and consumes it.
(push)
(assert publish) (assert (not (and (= r d) (= nd d) (= np r) (= nr 0))))
(check-sat)
(pop)
; Crash loses only unpublished volatile state, not durable history.
(push)
(assert crash) (assert (not (and (= nd d) (= np p) (= nr 0))))
(check-sat)
(pop)
; No reserve at cap, but a final durable reservation can still publish.
(push)
(assert (= d cap)) (assert reserve)
(check-sat)
(pop)
; No simultaneous reservation and publication.
(push)
(assert reserve) (assert publish)
(check-sat)
(pop)
; Duplicate publication without a fresh reserve is impossible.
(push)
(assert publish) (assert (> nr 0))
(check-sat)
(pop)
; Rejected action does not mutate any state.
(push)
(assert (not reserve)) (assert (not publish)) (assert (not crash))
(assert (or (not (= nd d)) (not (= np p)) (not (= nr r))))
(check-sat)
(pop)
; Witness final identity can be published.
(push)
(assert (= d cap)) (assert publish) (assert (= np cap))
(check-sat)
(pop)
; Witness a crash can burn an unpublished identity.
(push)
(assert crash) (assert (> r 0)) (assert (> nd np)) (assert (= nr 0))
(check-sat)
(pop)
; Mutant: publish a volatile next ID before durability; restart reissues it.
(push)
(assert (= r 0)) (assert (< d cap))
(assert (= historical (+ d 1)))
(assert (= historical (+ d 1))) ; same value on restart with unchanged D
(check-sat)
(pop)
; Mutant: rollback durable frontier to zero after a published identity.
(push)
(assert (>= p 1)) (assert (= historical 1))
(assert (<= historical p))
(assert (= historical (+ 0 1)))
(check-sat)
(pop)
; Mutant: do not clear reservation on publish; duplicate authority.
(push)
(assert publish) (assert (= historical r))
(assert (= historical np))
(check-sat)
(pop)
; Mutant: reset a burned reservation and reuse its identity.
(push)
(assert crash) (assert (> r 0))
(assert (= historical r)) (assert (= historical (+ (- d 1) 1)))
(check-sat)
(pop)
