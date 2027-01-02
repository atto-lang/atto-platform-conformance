--------------------------- MODULE Handoff ---------------------------
EXTENDS Naturals, FiniteSets

CONSTANTS Mode, Owners
VARIABLES fence, recovered, routes, phase, applied, effect, saved, reply, stale
vars == <<fence, recovered, routes, phase, applied, effect, saved, reply, stale>>
Epochs == 1..Owners
Init ==
    /\ fence = 1 /\ recovered = {} /\ routes = {}
    /\ phase = "empty" /\ applied = 0 /\ effect = "none"
    /\ saved = FALSE /\ reply = FALSE /\ stale = FALSE

\* Each claim binds a strictly newer grant to a fresh journal epoch.
\* Old endpoints may remain reachable with pending computations.
Claim ==
    /\ fence < Owners /\ fence' = fence + 1
    /\ UNCHANGED <<recovered,routes,phase,applied,effect,saved,reply,stale>>

Restore ==
    /\ fence \notin recovered /\ recovered' = recovered \cup {fence}
    /\ UNCHANGED <<fence,routes,phase,applied,effect,saved,reply,stale>>

Publish(e) ==
    /\ e \notin routes /\ e = fence
    /\ (e \in recovered \/ Mode = "early")
    /\ routes' = routes \cup {e}
    /\ UNCHANGED <<fence,recovered,phase,applied,effect,saved,reply,stale>>

\* One durable key. A delayed retry may arrive after retirement.
Admit ==
    /\ fence \in routes
    /\ (phase = "empty" \/ (Mode = "forget" /\ phase = "retired"))
    /\ phase' = "pending"
    /\ UNCHANGED <<fence,recovered,routes,applied,effect,saved,reply,stale>>

Commit(e) ==
    /\ phase = "pending" /\ e \in routes
    /\ (e = fence \/ Mode = "unfenced")
    /\ stale' = (e # fence) /\ applied' = applied + 1
    /\ phase' = "done" /\ effect' = "pending" /\ saved' = TRUE
    /\ UNCHANGED <<fence,recovered,routes,reply>>

\* A crash discards volatile execution only. The new writer must claim
\* before restoring. An unknown reply may be queried after replacement.
Answer ==
    /\ phase = "done" /\ saved /\ fence \in routes /\ ~reply
    /\ reply' = TRUE
    /\ UNCHANGED <<fence,recovered,routes,phase,applied,effect,saved,stale>>

Confirm ==
    /\ effect = "pending" /\ fence \in routes /\ effect' = "confirmed"
    /\ UNCHANGED <<fence,recovered,routes,phase,applied,saved,reply,stale>>

Retire ==
    /\ phase = "done" /\ reply /\ fence \in routes
    /\ (effect = "confirmed" \/ Mode = "discard")
    /\ phase' = "retired" /\ saved' = FALSE
    /\ UNCHANGED <<fence,recovered,routes,applied,effect,reply,stale>>

Serve == \E e \in Epochs : Publish(e)
Apply == \E e \in Epochs : Commit(e)
Next == Claim \/ Restore \/ Serve \/ Admit \/ Apply \/ Answer \/ Confirm \/ Retire
Spec == Init /\ [][Next]_vars /\ WF_vars(Restore) /\ WF_vars(Serve)
        /\ WF_vars(Apply) /\ WF_vars(Answer) /\ WF_vars(Confirm) /\ WF_vars(Retire)

Fenced == ~stale
Ready == routes \subseteq recovered
Once == applied <= 1
Receipt == (phase = "done") <=> saved
SafeRetirement == phase = "retired" => (reply /\ effect = "confirmed")
Progress == (phase = "pending") ~> (phase = "retired")
=====================================================================
