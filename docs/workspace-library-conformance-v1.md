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
