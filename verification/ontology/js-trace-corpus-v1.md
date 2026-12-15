# Synthetic JS-produced portable ontology traces v1

Host-only evidence for the candidate ATTO-ONTOLOGY-TRACE/1 format. This is not a production wire-format ratification, provenance, authorization, physical resource guarantee, compiler or guest proof.

The packed ASCII fixture js-trace-corpus-v1.txt has Git blob c88bafcfae2a759b1122771a549245dfc970e1e7, SHA-256 96ecbdca4d81b5bafe7b4c71c324fc7b446a675b466220e6e265209d4a9ce9d0. Actual certificates were emitted by JS source blob f76eef1853a0fa96f21fdab697469272343d9ed9 (atto-source.js#1329 head 92d4fd70cbd81937629e852b6aba6f5082c57a78), fetched and executed in an isolated V8 evaluation. Every emitted trace was decoded back to byte-identical ASCII and independently checked for graph closure or least-model membership before packing.

## Decode

Three LF-terminated lines: header ATTO-ONTOLOGY-JS-TRACE-CORPUS/1, 512 space-separated graph tokens, 64 space-separated ground tokens. A lone '-' encodes a header-only trace. Alphabet abcdefghijklmnopqrstuvwxyz0 encodes 0..26.

Graph mask m in 0..511: finite header ATTO-ONTOLOGY-FINITE/1 followed by constants C|a|N, C|b|N, C|c|N, relation R|p|N|N, then F|p|source|target for each set bit i in ascending order (source a+i/3, target a+i%3). End with Q|r|p,?x,?z|p,?x,?y|p,?y,?z. Each line LF terminated. Start trace with ATTO-ONTOLOGY-TRACE/1 and LF. Each character in token m decodes to n in 0..26 and a literal P|r|x|y|z line with x=a+n/9, y=a+(n/3)%3, z=a+n%3 (integer division). No inference in decoding.

Ground program mask r in 0..255, initial mask s in 0..3: finite header, R|a, R|b, ascending asserted F records for s, and Q|r<i>|head followed by ascending body atoms for each set bit i of r. Head is a for i<4, otherwise b; body mask is i%4. All lines LF terminated. Ground token index (((r&1)|((r&4)>>1)|((r&16)>>2)|((r&32)>>2))*4+s. Each digit d decodes to literal P|r<d> and LF after trace header. The remaining four rules include their own heads in their bodies and can never produce new facts. All 1,024 original outputs were checked byte-for-byte against this compression, not assumed.

## Executed evidence

Java 21.0.12.1 verifier blob e3cbe772931e7c4d031da1185f6bb689875741d6, validator c5f6a34d06b9a6a095891099e214730e3a11c7be, replay driver 92c05c7df05620ca15c69d8696add6f682c15cd9: javac -Xlint:all -Werror, 1,536 accepted traces, 3,370 rejected mutations, 4,543 resource cutoffs/exact-limit controls.

C++ verifier adf49d9edb54b4095182799dddbcd38dce51bd02, validator a040b6ad0d24324a86e934c19a04a1cdf3a09758, replay driver 4fcac37f1309908f15cb219e93bf935e2f5c4994: GCC 14.2 -O2 and Clang 17 -O1 ASan/UBSan with -Wall -Wextra -Wconversion -Werror -Wpedantic, each 1,536 accepted traces, 3,370 rejected mutations, 4,542 resource controls.

Independent Floyd-style reachability and intersection-of-models oracles check every returned fact list. Mutations append unknown rules, omit the last productive step, and duplicate derivations. Failed checks expose no partial facts or successful work count. Resource controls are implementation-local, including exact and one-less work, and one-less fact cap. They do not establish portable work counters. The corpus is intentionally restricted to finite positive graphs and ground programs; additional typed-domain/body-only-variable cases and cross-backend guest execution remain needed.

The backend PRs now include the exact pinned fixture and native replay drivers: atto-source.java#3886 (370cf1b1cadf92f29d60f807ec71bf395b15c998), atto-source.llvm#2441 (9ea4c9db14eee49105b365a2086a98a144b9441b). Hosted CI execution on these updated heads remains unverified.
