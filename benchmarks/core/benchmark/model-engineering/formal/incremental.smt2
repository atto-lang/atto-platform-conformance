; Abstract invalidation cut, arbitrary Boolean dependency membership.
(set-logic QF_UF)
(declare-const dirtyDependency Bool)
(declare-const dirtyConsumer Bool)
(declare-const edge Bool)
(declare-const changed Bool)
(declare-const validAfter Bool)
(define-fun nextDirty () Bool (or dirtyConsumer changed (and edge dirtyDependency)))
; Dirty bits are monotone within a revocation epoch.
(push)
(assert (and dirtyConsumer (not nextDirty)))
(check-sat)
(pop)
; Changed query cannot retain validation.
(push)
(assert (and changed (not nextDirty)))
(check-sat)
(pop)
; An affected dependency revokes a direct consumer.
(push)
(assert (and edge dirtyDependency (not nextDirty)))
(check-sat)
(pop)
; A certificate requires no outstanding invalidation.
(push)
(assert (= validAfter (not nextDirty)))
(assert (and validAfter nextDirty))
(check-sat)
(pop)
; Mutant: omit reverse propagation.
(push)
(assert (and edge dirtyDependency (not dirtyConsumer) (not changed) nextDirty))
(check-sat)
(pop)
; Positive: disconnected consumer can remain valid.
(push)
(assert (and (not edge) dirtyDependency (not dirtyConsumer) (not changed) (not nextDirty)))
(check-sat)
(pop)
