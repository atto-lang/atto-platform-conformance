; Local first-difference lemmas for tuple-key ordering.
; ASCII identifier characters in the finite IR are letters, digits, _, -, ., :.
; A comma is below every identifier character; a pipe is not.
; The lexicographic proof reduces to the first differing byte or term boundary.
(set-logic QF_LIA)
(declare-const x Int)
(declare-const y Int)
(define-fun ident ((c Int)) Bool
  (or (and (<= 48 c) (<= c 57)) (and (<= 65 c) (<= c 90))
      (and (<= 97 c) (<= c 122)) (= c 95) (= c 45) (= c 46) (= c 58)))
(assert (ident x))
(assert (ident y))
; Tuple term prefix: separator sorts below a continuation.
(push)
(assert (not (< 44 x)))
(check-sat)
(pop)
; JSON string closing quote has the same boundary order on this alphabet.
(push)
(assert (not (< 34 x)))
(check-sat)
(pop)
; JSON serialization does not escape any admitted identifier character.
(push)
(assert (or (= x 34) (= x 92) (< x 32)))
(check-sat)
(pop)
; Strict term order is unchanged at a differing identifier byte.
(push)
(assert (< x y))
(assert (not (< (- x 32) (- y 32))))
(check-sat)
(pop)
; Negative control: pipe-delimited record sorting reverses a term prefix.
(push)
(assert (> 124 x))
(check-sat)
(pop)
; Negative control: allowing a comma inside an identifier loses delimiting.
(push)
(declare-const forbidden Int)
(assert (= forbidden 44))
(assert (not (< 44 forbidden)))
(check-sat)
(pop)
