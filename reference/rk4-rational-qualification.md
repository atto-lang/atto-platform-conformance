# Exact rational guest qualification

The previous five-lane matrix failed at Rust compiler revision `5442b9bcb8a5dba7538aed5652e532121faca39e`: 55 Rust compilation errors (missing parser/lexer interfaces and incomplete exhaustive matches). This is a compiler build regression, not a failed numerical assertion. Preserve the failing evidence: https://github.com/chapter-publishing-test/product-chptr-cli-ci/actions/runs/49219159510/job/151416532639.

JS, Forge, LLVM and the independent Rust revision `49e45fef4cbb3f2a3dee2ae593aa9a5e7bc9ad12` all executed the same 22 scalar cases plus the wrong-coefficient control with matching source digests. The nonbuilding historical Rust pin is explicitly superseded by a current-main candidate, not counted as passing. Both Rust lanes remain required, and the new revision must execute the full guest suite before merging. No claim of full numerical solver or actor parity.
