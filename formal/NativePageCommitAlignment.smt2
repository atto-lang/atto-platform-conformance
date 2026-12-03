; Arbitrary positive OS commit unit. Model integer page rounding, not RSS.
(set-logic QF_NIA)
(set-option :timeout 5000)
(declare-const p Int)
(declare-const reserve Int)
(declare-const cap Int)
(declare-const end Int)
(assert (and (> p 0) (>= reserve cap 0) (>= end 0)))
(define-fun floorcap () Int (* (div cap p) p))
(define-fun floorreserve () Int (* (div reserve p) p))
(define-fun roundend () Int (* (div (+ end (- p 1)) p) p))
; admission against rounded cap exactly characterizes writable page footprint.
(push)(assert (distinct (<= end floorcap) (<= roundend cap)))(check-sat)(pop)
(push)(assert (<= end floorcap))(assert (or (> roundend floorreserve) (> roundend cap) (< roundend end)))(check-sat)(pop)
(push)(assert (<= end floorcap))(assert (distinct (mod roundend p) 0))(check-sat)(pop)
; A second commit starts at an aligned offset and does not exceed cap.
(declare-const old Int)
(push)(assert (and (>= old 0) (<= old roundend) (= (mod old p) 0) (<= end floorcap)))
(assert (or (< (- roundend old) 0) (distinct (mod (- roundend old) p) 0)))(check-sat)(pop)
; SAT controls for legacy raw-byte charging and subpage commits.
(push)(assert (= p 4096))(assert (= cap 4097))(assert (= end 4097))(assert (<= end cap))(assert (> roundend cap))(check-sat)(pop)
(push)(assert (= p 4096))(assert (= old 1024))(assert (distinct (mod old p) 0))(check-sat)(pop)
