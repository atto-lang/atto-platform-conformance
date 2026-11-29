# Immutable capture and computed callable qualification

Evidence classes must not be combined into a compiler pass.

* `node formal/immutable-capture-escape-refinement.mjs`: 4,096 four-node directed graphs (excluding self edges), all 16 sink masks, three sink categories and all four roots. 786,432 comparisons against Floyd-Warshall reachability: 671,232 escaping/conservatively ineligible and 115,200 local; four mutations detected. Graph construction, lifetime facts and alias completeness are assumed, not proved.
* Native host reference `formal/immutable_capture_reference.c`: tested with Clang/GCC at O0/O2 and Clang O1 ASan/UBSan on Linux x86-64, all five passed. Each run compares scalar lifting and a const stack capture environment against an independent widened arithmetic reference over 1,000 input triples; 520 overflow outcomes, 2,000 calls, zero wrapped malloc/calloc/realloc in the armed region. A non-elidable positive allocator control is required. Exact source blob 1e48f2f3c18226b448a39ec97163852ea6954339. HOST_REFERENCE_ONLY, not production compiler or complete heap observation. Example command:
  
      clang -std=gnu11 -O2 -Wall -Wextra -Werror -fno-builtin formal/immutable_capture_reference.c -Wl,--wrap=malloc,--wrap=calloc,--wrap=realloc -o /tmp/atto-capture-reference
      /tmp/atto-capture-reference

* LLVM #1205 stacks on typed #1203 and admits only bounded closed positional checked i64 expressions. Existing backend lowers arguments in source order. Six new source fixtures at O0/O2; corresponding Rust #895 and Java #2142 guest cases authored. All actual compiler runs remain NOT_EXECUTED. Computed caller IR translation validation and actual first-trap invocation behavior remain pending.

Production immutable-capture admission must establish the exact lexical binding, immutable scalar value, initialization before capture, correct evaluation time, absence of escape and suspension, and disjoint ownership/borrow requirements before scalar lifting. Do not infer any of these from the host reference. No private source export is authorized by this qualification.
