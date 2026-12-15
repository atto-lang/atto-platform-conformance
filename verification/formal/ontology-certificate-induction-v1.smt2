; Arbitrary abstract atom/rule domains. Local inductive obligations, not a
; mechanized proof of the typed decoder, finite termination, or production code.
(set-logic UF)
(set-option :timeout 10000)
(declare-sort Atom 0)
(declare-sort Rule 0)
(declare-fun body (Rule Atom) Bool)
(declare-fun head (Rule) Atom)
(declare-fun initial (Atom) Bool)
(declare-fun known (Atom) Bool)
(declare-fun target (Atom) Bool)
(declare-const chosen Rule)
(declare-const witness Atom)
(define-fun enabled ((r Rule)) Bool
  (forall ((a Atom)) (=> (body r a) (known a))))
(define-fun target-closed () Bool
  (forall ((r Rule))
    (=> (forall ((a Atom)) (=> (body r a) (target a))) (target (head r)))))
(define-fun known-closed () Bool
  (forall ((r Rule)) (=> (enabled r) (known (head r)))))
(define-fun included () Bool (forall ((a Atom)) (=> (known a) (target a))))
(define-fun next ((a Atom)) Bool (or (known a) (= a (head chosen))))
; Base: starting from asserted facts preserves inclusion in every closed model
; containing the assertions. Closure is not needed for this obligation.
(push)
(assert (forall ((a Atom)) (= (known a) (initial a))))
(assert (forall ((a Atom)) (=> (initial a) (target a))))
(assert (known witness))
(assert (not (target witness)))
(check-sat)
(pop)
; Inductive step: productive legal replay preserves inclusion in arbitrary
; closed target. No bound on number of atoms, rules or proof steps.
(push)
(assert included)
(assert target-closed)
(assert (enabled chosen))
(assert (not (known (head chosen))))
(assert (next witness))
(assert (not (target witness)))
(check-sat)
(pop)
; Replay is inflationary, irrespective of the chosen rule.
(push)
(assert (known witness))
(assert (not (next witness)))
(check-sat)
(pop)
; Saturation: if all enabled rules have their heads present, no legal
; productive replay can still extend the closure.
(push)
(assert known-closed)
(assert (enabled chosen))
(assert (not (known (head chosen))))
(check-sat)
(pop)
; Mutant: skip premise check, inclusion can be broken even with a closed target.
(push)
(assert included)
(assert target-closed)
(assert (not (enabled chosen)))
(assert (not (known (head chosen))))
(assert (next witness))
(assert (not (target witness)))
(check-sat)
(pop)
; Mutant: skip saturation, a productive step can remain even when known
; contains the initial facts and is included in a closed target.
(push)
(assert included)
(assert target-closed)
(assert (forall ((a Atom)) (=> (initial a) (known a))))
(assert (enabled chosen))
(assert (not (known (head chosen))))
(check-sat)
(pop)
