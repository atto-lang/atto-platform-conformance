# Extension methods v1: int and bool

58 whole-program cases for the proposed [extension methods v1](https://github.com/atto-lang/atto-spec/pull/1076) (S-64): 20 valid programs with an expected result, and 38 invalid ones. The rules are still under review, so these are target cases, not a ratified contract.

`cases.json` holds every source file as a list of lines. Sources are kept in one file because the repository is over its tracked-file limit ([#2344](https://github.com/atto-lang/atto-platform-conformance/pull/2344)). For each case:

| Field | Meaning |
| --- | --- |
| `rule` | Rule in the spec proposal. `S2` and `S7` mean sections 2 and 7 |
| `result`, `stdout` | What `main` returns and prints |
| `reject` | The required diagnostic code. `null` means the spec only asks for the ordinary error, so any code counts except `E_UNSUPPORTED` |
| `control` | The valid case that must pass before this rejection counts |
| `files` | Path to source lines. `main.atto` is the entry file |

A backend without the feature rejects every program, so it would otherwise appear to pass the invalid cases. The `control` field prevents that.

## Running a backend

```sh
node run.mjs rust-wasm.mjs /path/to/attoc /path/to/atto_compiler.wasm
```

The runner exits 0 when every case passes, 1 when a case fails and 2 when a case was not executed. To add a backend, write an adapter like `rust-wasm.mjs`; `run.mjs` documents the interface.

`node --test tests/extension-methods-v1.test.mjs` checks the case file and the runner. It does not compile Atto.

## Status

| Backend | Status |
| --- | --- |
| Rust/Wasm | 58 of 58 pass locally on [atto-source.rs#2321](https://github.com/atto-lang/atto-source.rs/pull/2321), commit `dc3096b9b`, which is an unmerged draft |
| All others | NOT_EXECUTED |

## Not covered

Struct, class, enum, record and `string` receivers, and therefore rules D2, D4, D5 and C2. Generic functions, suspending extensions and package imports are also left out.
