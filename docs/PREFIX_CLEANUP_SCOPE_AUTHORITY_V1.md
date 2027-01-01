# Prefix cleanup registration scope authority

This abstract SMT model supplements the existing cleanup publication and lexical stack models with the source registration authority required by merged specification PR #391. A prefix statement may publish in its own open invocation only, after handler checking and complete capture, within capacity. An input-first stage or expression-position cleanup has no authority. Denied publication preserves both stacks, and admitted publication increments only its owner. Six deliberate admission faults must produce counterexamples.

Replay with Z3: `node formal/check-prefix-cleanup-scope-authority-v1.mjs`.

The model assumes atomic publication and checked capture success. It does not prove the compiler produces these facts, guest cleanup execution, scheduling, ownership transfer, or cancellation liveness. Actual Rust compiler traces and negative source tests remain separate evidence.
