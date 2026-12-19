# Plan cross-backend qualification for eight workspace libraries

Draft proposal · NOT_EXECUTED · No implementation or backend support claimed.

Use a fresh workspace W with note A linking to B, revision 7 and an independent peer P. Pin fixtures, schemas, tokenizer and vector provider. Replace wall-clock sleeps with controlled barriers at durable writes, publication and acknowledgement.

| Case | Unit | Stimulus | Required observation |
| --- | --- | --- | --- |
| WS01 | `std.vault` | Race two writes from 7, drop the winner’s reply and retry its ID | One revision 8, one conflict, same winning receipt |
| WS02 | `std.blob` | Upload in chunks, corrupt the last chunk, then retry cleanly | No partial reference, verified bytes after retry, foreign workspace denied even with ID |
| WS03 | `std.snapshot` | Pin 8, edit to 9, restore 8 against 9 | Revision 10 has contents of 8. Unknown schema leaves 10 unchanged |
| WS04 | `std.eventlog` | Append two events at tail 0, restart before reply and resend | Positions 1 and 2 only. Changed payload under same command ID rejected |
| WS05 | `std.sync` | Partition W and P, delete versus edit, deliver twice in both orders | One conflict with both versions. No silent loss. Same resolution replicated to both peers |
| WS06 | `std.graph` | Add B → A, traverse, rename B and remove A → B | Each reachable node visited once, stable B identity, no remaining backlink from A |
| WS07 | `std.index` | Skip revision 8 and submit 9, then rebuild and compare with sequential application | Gap detected, no false watermark, equal postings and backlinks at 9 |
| WS08 | `std.search` | Query 8 while indexed at 7, revoke B before next page, switch vector dimensions | Strict lag, invalidated cursor, no B snippet or count, incompatible vectors rejected |

## Combined restart case

Project WS04 into a vault. Stop the process after publication and before indexing. Recover using the projection cursor, rebuild the index and compare with an uninterrupted run. Require the same object identities, event positions, graph and deterministic text ranking. A network observer must see no outbound requests in offline mode.

## Evidence to collect

Run each applicable case with identical positive and negative .atto fixtures under single-threaded and multithreaded guest scheduling. Include cancellation under a full queue and check for leaked pins, writers and subscriptions. Record backend and runtime commits, shared source lock, guest artifact, target, scheduling mode, fault point, actual trace and executed job steps. Record guest AOT and guest GC independently of host configuration.

All cases start NOT_EXECUTED. Report unsupported capabilities separately. An absent semantic provider must return a typed unsupported result. Passing that negative case leaves positive semantic retrieval unverified. Host simulations cannot establish guest parity.

## Cross-compiler actor durability

Use the [reactivation proposal](https://github.com/atto-lang/atto-spec/pull/940) and [proof obligations](https://github.com/atto-lang/atto-formal-verification/pull/131). Start with counter 41, epoch 7 and an empty durable inbox. Inject one increment with stable ID M. Capture committed positions and receipts independently of process-local logs.

| Case | Injection | Required observation |
| --- | --- | --- |
| DA01 | Append M during drain, kill after handoff before wake notification | Recovery finds M. Final counter 42 and one consumption receipt |
| DA02 | Race two restorers, then resume the old owner | One current writer, old commit rejected and no stale authoritative reply |
| DA03 | Kill before and after publishing state plus cursor, retry M | Recover 41 with M pending or 42 with M consumed. Finish at 42 |
| DA04 | Supply a corrupt image, wrong tenant or unsupported codec | No guest turn, no implicit reset, retained work and bounded failure |
| DA05 | Attempt eviction while holding a live borrow or suspended invocation | Defer eviction, preserve accounting, succeed only after verified retirement |
| DA06 | Cancel a timer before admission and deliver its delayed generation | No stale firing. A newly scheduled generation still fires |
| DA07 | Revoke a required capability while dormant | No authority from snapshot bytes and no partial dispatch |

Run same-backend restart first for Java, Rust, LLVM, .NET, Cranelift, JS, Forge and Wasmtime. For each declared portable profile, repeat DA01 and DA04 in both producer/consumer directions across distinct backends using the same schema and guest sources. Record both artifact identities, image format, execution modes and actual process termination method. Compare semantic outcomes across schedules. A simulated process stop cannot establish crash durability. Keep missing runs NOT_EXECUTED and explicitly unsupported profiles separate.
