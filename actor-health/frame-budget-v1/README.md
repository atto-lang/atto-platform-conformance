# Scalar actor frame budget v1

The same vectors drive two compiler adapters. A successful receipt is required for each admitted turn. Zero depth denies the first turn. A lifetime cap N admits N turns, then causes an actor-local panic. The failed instance must reject further mail and a live peer must subsequently return 42. The 65-turn controls distinguish a missing lifetime cap from the maximum explicit cap of 64.

Run from this directory with Node 24. Supply a JS checkout or a native LLVM checkout with its built compiler.

```sh
node run.mjs js /path/to/atto-source.js
node run.mjs llvm /path/to/atto-source.llvm /path/to/build/oreslang-llvmc clang-18
```

The JS adapter imports the generated trusted worker module and calls its route ABI. The Linux LLVM adapter links generated handlers with the real runtime under ASan and UBSan. The host driver wraps main to sequence by receipts and checks supervisor notices after shutdown. JS uses the worker panic metadata and terminal error. The two adapters use backend-specific actor syntax and share the policy text. They do not establish identical source grammar, recursive stack bounds, suspended-task parity, or native crash containment.

New adapters must execute all vectors, including invalid policies with no artifact produced. Missing adapters and unexecuted cases provide no evidence of support.
