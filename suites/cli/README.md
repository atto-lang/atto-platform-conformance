# Atto CLI conformance

This repository tests CLI transport behavior, distinct from language semantics and executed guest parity in atto-platform-conformance and atto-compilers-parity-testing. The launcher and shared contracts remain atto-cli, atto-cli-core.rs and atto-cli-spec.md.

Initial required lane: `bash ci/qualify.sh`. It checks the exact public source commit/tree of JS and Forge, builds the actual Forge scalar executable, invokes both existing restricted diagnostic JSONL transports, and validates five cases per backend (accepted, unresolved, UTF-8 byte-offset unresolved, unsupported profile and absent input). It checks exact structured unresolved diagnostic equivalence, exit states and stdout isolation. No mock compiler is used. The integration test is deliberately ignored by ordinary Cargo tests; the explicit required lane must execute it, and a missing backend is a failure rather than a skip. These are real compiler checks, not compiled guest execution or full-language type checking.

Initial scope: JS 475778d7555cdc4bc0f1980f798ecae26dbbbea7 and Forge 92e14cb0d3be4b68f1a054df50cd204223884b50, their closed scalar JSONL diagnostic profile. LLVM, Java, .NET, Rust, Cranelift, HDL, realtime and other source backends remain NOT_EXECUTED here. Wasm and Wasmtime are execution hosts, not independent source compilers. The normal launcher adapter is not yet qualified by this direct transport test. Do not promote this bounded profile to a full parity claim.

Follow organization governance. A zero-step workflow is NOT_EXECUTED.

## CLI contract

The v1 candidate requires exact spec/component/toolchain identities, actual direct and launcher-mediated operations, meaningful output/exit/side-effect checks and negative cases. Coverage must include manifest validation, target projection, routing combinations, local fallback, managed failure and structured stdout. The JS/Forge lane described above is limited to direct diagnostic transports; it does not satisfy the remaining full CLI or backend qualification obligations.

### Specification and qualification

Candidate v1 sources: [commands](https://github.com/atto-lang/atto-cli-spec.md/blob/35de2dfed406db2ad4b74a78ce99ae7b6ff81362/spec/commands-v1.md), [dispatch](https://github.com/atto-lang/atto-cli-spec.md/blob/35de2dfed406db2ad4b74a78ce99ae7b6ff81362/spec/dispatch-v1.md), [manifest/distribution](https://github.com/atto-lang/atto-cli-spec.md/blob/35de2dfed406db2ad4b74a78ce99ae7b6ff81362/spec/cli-manifest-v1.md), [Rust repository layout](https://github.com/atto-lang/atto-cli-spec.md/blob/35de2dfed406db2ad4b74a78ce99ae7b6ff81362/spec/repository-layout-v1.md), [conformance](https://github.com/atto-lang/atto-cli-spec.md/blob/35de2dfed406db2ad4b74a78ce99ae7b6ff81362/spec/conformance-v1.md), [check verdicts](https://github.com/atto-lang/atto-cli-spec.md/blob/35de2dfed406db2ad4b74a78ce99ae7b6ff81362/spec/check-verdict-v1.md). Record unsupported and not-executed cases explicitly; requirements are not release evidence.
