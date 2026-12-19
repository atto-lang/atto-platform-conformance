; Abstract source/generated import authority, not a compiler refinement proof.
; File, provider, member and kind identities are arbitrary integers.
(set-logic QF_LIA)
(declare-const owner Int)
(declare-const provider Int)
(declare-const member Int)
(declare-const selectedProvider Int)
(declare-const selectedMember Int)
(declare-const kind Int)
(declare-const selectedKind Int)
(declare-const explicitNamespace Bool)
(declare-const sourceAuthored Bool)
(declare-const hiddenEdge Bool)
(declare-const publicMember Bool)
(declare-const selectedPresent Bool)
(declare-const selectedPublic Bool)
(declare-const selectionKindMatches Bool)
(declare-const sameLeaf Bool)
; A declaration selection is checked even if the eventual call is unused.
(define-fun validSelection () Bool (and selectedPresent selectedPublic selectionKindMatches))
(define-fun exactSelection () Bool
  (and (= provider selectedProvider) (= member selectedMember) (= kind selectedKind)))
(define-fun hiddenAllowed () Bool (and hiddenEdge (not sourceAuthored) validSelection exactSelection))
(define-fun namespaceAllowed () Bool
  (and (not hiddenEdge) explicitNamespace (= provider selectedProvider) publicMember))
(define-fun admit () Bool (or hiddenAllowed namespaceAllowed))
; 1. Raw source cannot name a compiler-owned hidden edge, even for a public member.
(push) (assert (and hiddenEdge sourceAuthored admit)) (check-sat) (pop)
; 2. Generated edges must match the exact selected member.
(push) (assert (and hiddenEdge admit (distinct member selectedMember))) (check-sat) (pop)
; 3. Same namespace leaf cannot substitute a different provider identity.
(push) (assert (and admit sameLeaf (distinct provider selectedProvider))) (check-sat) (pop)
; 4. Selection kind cannot be changed after checking.
(push) (assert (and hiddenEdge admit (distinct kind selectedKind))) (check-sat) (pop)
; 5. Invalid/unused typed selection cannot authorize its hidden edge.
(push) (assert (and hiddenEdge admit (not validSelection))) (check-sat) (pop)
; 6. An ordinary namespace edge requires public member authority.
(push) (assert (and (not hiddenEdge) admit (not publicMember))) (check-sat) (pop)
; 7. No ambient namespace access without an explicit namespace import.
(push) (assert (and (not hiddenEdge) admit (not explicitNamespace))) (check-sat) (pop)
; 8. Source owner identity alone does not confer provider authority.
(push) (assert (and (= owner provider) (distinct provider selectedProvider) admit)) (check-sat) (pop)
; Positive witnesses, including equal leaf names with distinct providers.
(push) (assert (and hiddenEdge (not sourceAuthored) validSelection exactSelection admit)) (check-sat) (pop)
(push) (assert (and (not hiddenEdge) sourceAuthored explicitNamespace publicMember
  (= provider selectedProvider) admit)) (check-sat) (pop)
(push) (assert (and sameLeaf (distinct provider selectedProvider) (not admit))) (check-sat) (pop)
