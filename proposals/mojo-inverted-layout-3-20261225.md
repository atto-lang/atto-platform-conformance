# Define inverted layout and device qualification matrix

Status: proposed, not implemented or qualified.

## Requirements

Require real guest fixtures for mixed scalar fields, empty and partial blocks, overflow, alignment, detached snapshots, stale handles, overlapping loans, SIMD tails and device lifetime. Compare logical results across scalar and vector variants; distinguish unsupported hardware from failed tests. Record exact compiler/tree/target and executed test receipts.

## Integration gates

Reconcile existing specifications and open work before implementation, including atto-source.llvm#1870/#1875 and atto-source.java#1254. Preserve full AOT, zero-GC capability, actor isolation, stackless continuations and single/multithread parity. No private source export. Require exact-head executable conformance and independent review before merge. Current evidence: NOT_EXECUTED.

AI author: ChatGPT GPT-6.2 Sol.
