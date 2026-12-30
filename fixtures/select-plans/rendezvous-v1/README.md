# Select rendezvous v1

Run from this directory against the experimental JS and LLVM branches.
The LLVM path uses the JS checkout for structured lowering and compiles the
native runtime and actor scheduler from source on each run. It needs Node,
C11 and C++20 compilers, Python 3 and LLVM llc (override CC, CXX or LLC).
The JS checkout must be writable for temporary package-local modules.

```sh
python3 check.py --js /path/to/atto-source.js
python3 check.py --js /path/to/atto-source.js --llvm /path/to/atto-source.llvm
python3 check.py --adapter /path/to/another-compiler-runner
```

An external adapter receives one absolute .atto path per invocation. Compile
and execute that file. On success print the decimal result and LF to stdout
and exit 0. For a guest error print only the diagnostic code and LF to stderr
and exit 1. Leave the other stream empty. Use a distinct exit status for
infrastructure or compiler errors. Each adapter invocation has 90 seconds.
No cases may be skipped.

The 24 programs exercise single-owner channels. A live writer observes
replacement (73), while a snapshot keeps its original payload (40).
Subtraction detects swapped group bindings (29). The flexible sender must
choose its second arm so another sender can use the first channel (19).
Removing an incomplete group leaves the buffered value available (53).
Two independent writers meet a two-of-three quorum (27). Error cases
distinguish cancellation from a write that cannot commit.

This suite does not establish cross-actor safety or independent frontend
parity. Run the adjacent typed-v1 negative compiler cases separately.
