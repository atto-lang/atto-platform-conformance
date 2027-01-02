# Five compiler candidates and the independent borrow checker

On macOS arm64 each candidate executed 70 valid programs from
[v3](../../../contracts/call-site-ownership-v3.json) and three from
[closure forwarding](../../../contracts/call-site-ownership-escapes.json).
Each compiler refused 130 invalid v3 programs and six invalid forwarding
programs. The two inventories are disjoint. The 365 successful executions
and 680 refusals cover 1,045 decisions. The earlier 116 v2 cases are a
subset of v3 and do not contribute an additional count.

| Candidate | Compiler commit | Execution | v3 | Forwarding |
| --- | --- | --- | --- | --- |
| [Java](https://github.com/atto-lang/atto-source.java/pull/4418) | `0f98927d7d` | Direct JVM classfiles with the root scheduler | [200/200](v3/java.json) | [9/9](escapes/java.json) |
| [Graal](https://github.com/atto-lang/atto-source.graal/pull/134) | `00e11c174a` | Hosted Truffle | [200/200](v3/graal.json) | [9/9](escapes/graal.json) |
| [LLVM](https://github.com/atto-lang/atto-source.llvm/pull/3028) | `2579c3f2e5` | Native | [200/200](v3/llvm.json) | [9/9](escapes/llvm.json) |
| [Cranelift](https://github.com/atto-lang/atto-source.cranelift/pull/1446) | `0078f639fb` | Native | [200/200](v3/cranelift.json) | [9/9](escapes/cranelift.json) |
| [.NET](https://github.com/atto-lang/atto-source.net/pull/1544) | `942554d570` | Managed .NET | [200/200](v3/net.json) | [9/9](escapes/net.json) |
| [Standalone](https://github.com/atto-lang/atto-borrow-checker.rs/pull/188) | `cfa98208ec` | Source diagnostics only | [200/200](v3/standalone.json) | [9/9](escapes/standalone.json) |

The compiler reports identify exact commits, Git trees, contract blobs and
individual guest source blobs. The links describe the changes. PR heads can
move. Java and Graal used local integration commits. Java combined changes
from #4372, #4374, #4382 including #4376, #4402, #4407 and the scheduler
change from #4418 on `c070f16dd6`. Graal combined #119, #131, #132 and
#134. The two native compilers used runtime source `044ee947fd`. The
managed v3 run shared the Roslyn compiler and executed each emitted guest
separately.

Each compiler made its own decisions. The checker ran separately. The
contract requires a specific diagnostic code on 123 v3 cases and all six
forwarding refusals. Seven older v3 cases specify the reason. For example,
the .NET compiler reports `E_OWNERSHIP` for the live loan across suspension
and the checker reports `E_SUSPEND_WITH_LIVE_LOAN`. Both diagnose the loan.
The checker retains its original signature code in its reports.

## Verify the records

From the repository root, check the files and run the [inventory and
comparison tools](../../../tools/ownership-contract/README.md).

```sh
set -eu
dir=evidence/ownership-candidates
(cd "$dir" && shasum -a 256 -c SHA256SUMS)
cargo test --locked --manifest-path tools/ownership-contract/Cargo.toml
cargo build --locked --manifest-path tools/ownership-contract/Cargo.toml --bin standalone
runner=tools/ownership-contract/target/debug/standalone
for suite in v3 escapes; do
  for backend in java graal llvm cranelift net; do
    "$runner" compare "$dir/$suite/standalone.json" "$dir/$suite/$backend.json"
  done
done
```

The release workflow separately runs a freshly built checker against both
sets of archived reports and the release matrix. Its six original release
pins are unchanged. This archive provides local ownership results only.
Native Image, NativeAOT, Spin HTTP behavior, performance, full lifetime
coverage and the current main branches require separate verification.
