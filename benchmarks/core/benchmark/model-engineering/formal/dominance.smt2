; Abstract SSA path certificate: ordinary uses must follow their definition.
; Phi uses are checked on reachable incoming edges, not the joined block.
; Local obligations only; no CFG extraction or implementation proof.
(set-logic QF_UF)
(declare-const seenBefore Bool)
(declare-const atDef Bool)
(declare-const reachable Bool)
(declare-const claim Bool)
(declare-const reachA Bool)
(declare-const reachB Bool)
(declare-const definedA Bool)
(declare-const definedB Bool)
(define-fun seenAfter () Bool (or seenBefore atDef))
(define-fun permit () Bool (and reachable claim seenBefore))
(define-fun phiPermit () Bool (and (or reachA reachB) (or (not reachA) definedA) (or (not reachB) definedB)))
; Path history is monotone.
(push)
(assert (and seenBefore (not seenAfter)))
(check-sat)
(pop)
; An ordinary use cannot precede its definition on a reachable path.
(push)
(assert (and permit (not seenBefore)))
(check-sat)
(pop)
; A reachable incoming edge cannot lack its operand definition.
(push)
(assert (and phiPermit (or (and reachA (not definedA)) (and reachB (not definedB)))))
(check-sat)
(pop)
; Mutant: union at a join instead of intersection.
(push)
(assert (and reachA reachB (or definedA definedB) (not phiPermit)))
(check-sat)
(pop)
; Mutant: current-block definition incorrectly licenses earlier use.
(push)
(assert (and reachable claim atDef (not seenBefore) seenAfter (not permit)))
(check-sat)
(pop)
