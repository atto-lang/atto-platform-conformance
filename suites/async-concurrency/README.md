> **AI agent instructions (organization-wide):** Before working on code, issues, or pull requests, read and follow the [organization `AGENTS.md`](https://github.com/atto-lang/.github/blob/main/AGENTS.md), including its **merge-first stealth-development policy**. Honor any repository-local `AGENTS.md`, explicit holds, and GitHub-enforced rules.

# AttoLang async, actor and channel tests

Run the concurrency suite in `suites/async-concurrency` in
[atto-platform-conformance](https://github.com/atto-lang/atto-platform-conformance).
The tests use the pinned [AttoLang Java compiler and runtime](https://github.com/atto-lang/atto-source.java)
as a Maven dependency. The native carrier is built from that same source tree.
The [language specification](https://github.com/atto-lang/atto-spec) defines the language contract.

The embedded select-arm, actor-wait and untrusted-actor programs use the
assignment spelling accepted by compiler revision `3f709fbf`. They are
compatibility inputs for that revision. When changing the pin, rerun all
three cases with the updated grammar.

## Run

Install JDK 21 or 25, Maven, Git, and a C compiler on Linux or macOS, then run:

```sh
./scripts/test.sh
```

The script fetches the exact upstream commit in `compiler-revision.txt` into the
ignored `.compiler/` build cache. It rejects dirty source, exports tracked files into a fresh ignored `.work/` build directory, builds the upstream JNI carrier library and
installs the compiler JAR under a commit-specific Maven version, then runs all
harness tests with that JAR and native library. CI uses the same command on Linux
and macOS with JDK 21 and 25. No compiler source is copied into this repository.

After bootstrapping, individual tests can be run with:

```sh
mvn -Dores.thread.native.path="$PWD/.compiler/target/native/liboresthread.dylib" -Dtest=SelectSchedulerProofTest test
```

Use `liboresthread.so` on Linux. The native library must come from the same
upstream checkout as the JAR.

## CI compiler checkout

CI checks out the exact public [Atto Java compiler](https://github.com/atto-lang/atto-source.java) revision recorded in `compiler-revision.txt`. The harness verifies its Git tree against `compiler-tree.txt` before building. No cross-repository secret or token is required. For private compiler revisions, use an authorized private test carrier with a verified same-repository source mirror; never publish private source as a CI workaround.

## Updating the compiler

Commit compiler fixes to `atto-source.java`, then update `compiler-revision.txt`, `compiler-tree.txt`, and `oreslang.version` in `pom.xml` to the full upstream
commit SHA (`0.1.0-<SHA>` for the Maven version). The script checks that these pins
agree. Confirm the pinned commit and tree are accessible to the runner, then run `./scripts/test.sh` before submitting the update.

The current pin follows compiler convergence #431, actor proofs #415, and the
shared-carrier/host-handle fixes in #432.
It also retains newer upstream isolation checks. It does not imply that this
concurrency stack has merged into upstream `main`.

For local validation of an unpushed upstream commit, set `ORESLANG_SOURCE_URL` to
an absolute path to its Git checkout. The full commit pin still applies.

See `PROOF_MATRIX.md` for the invariants covered and outstanding contract gaps.
Passing this suite does not close those gaps.

## Combined proofs and repeated runs

`ChannelLanguageCombinationTest` executes six real source programs, including
async/await + rendezvous read/write Futures, dynamic select, buffered blocking
operations, shared/isoactor callable results, `nb cb writech`, and detached
`nb select` arms. The compiler pin includes a fix for suspension detection in
nested call arguments/receivers: `stdio.stdout.write(worker())` must print the
actor result rather than an internal Future object.

`ActorTaskChannelCombinationTest` exercises eight pending operation/domain
combinations (read, write, select-read, select-write × SHARED/PRIVATE) and actor
cancellation. `ActorGroupChannelPipelineTest` connects reliable event fanout,
eight shared actor tasks on one carrier, channel writes, and scheduler select.
These tests distinguish the resumable runtime ABI from source lowering.

After `./scripts/test.sh`, run `./scripts/stress.sh 10` to repeat all four
classes in fresh Maven test processes. CI runs these repetitions in every
Linux/macOS × JDK 21/25 job. See the proof matrix for the remaining gaps.

`ActorStopMailboxRaceTest` exercises 1,000 task-completion/normal-stop races per
run. The compiler pin also fixes mailbox polling racing with channel close.

## Remaining-gap validation (2026-10-06)

`SourceActorWaitProofTest` proves genuinely pending source `readch`, `writech`,
`await nb readch`, and `select` on a single shared carrier: another actor executes
before the host releases the rendezvous, and the source actor resumes with the
same identity on a fresh scheduler dispatch. Its allowlisted test bridge supplies
a real channel; it does not simulate the runtime or scheduler.

`ActorGroupMailmanTest` proves serialized CONTROL delivery, sequencing, authority
boundaries, bounded outbox cleanup, and a mixed SHARED/PRIVATE/UNTRUSTED group.
The converged harness has 199 tests, including the seven binding/mailbox acceptance groups.

The persistent-actor CI job now uses the same compiler pin and tree as the
concurrency harness. It runs lexical, spawn, mail-type, shared-code-image and
actor-state ownership proofs on that converged implementation.

HungryActor remains a standalone dedicated-native-carrier API. Its existing
carrier and starvation tests pass, but it cannot join ActorRuntime ActorGroups.
Hungry group membership and unified persistent-class/channel lowering therefore
remain implementation gaps, not passing coverage.

## 2026-10-06 compiler PR compatibility

For the latest 10 upstream Oreslang compiler PRs, see [docs/compiler-pr-sync.md](docs/compiler-pr-sync.md). The compiler convergence is merged and the pins now identify its validated successor. The proposal document is historical; current executable coverage is listed in BINDING-AND-MAILBOX-PROOF-MATRIX.md.

## Repository ownership and migration

The former [async-testing repository](https://github.com/atto-lang/async-testing)
is archived. Use `.atto` for new source files. Preserve existing `.ores` fixtures,
published identifiers and Maven coordinates when updating the AttoLang name.

- **Scope:** structured-concurrency, cancellation, task/actor/channel/select test fixtures and independent receipts.
- **Not this repo:** backend scheduler implementations or source-free guest-test claims.
- **Ownership:** [atto-lang](https://github.com/atto-lang) is the canonical home for specs, compilers, portable core/std, developer tooling, conformance and ecosystem examples. [atto-co](https://github.com/atto-co) separately governs managed infrastructure. Existing repositories are not automatically transferred source identities.

For future transfers, document the source and destination repository IDs, immutable head SHA/tree, rollback owner, protections, access, PRs/releases, Actions/runners, packages, deploy keys, Apps, webhooks, Pages and consumers. Obtain the appropriate source/target and security authorization; never publish private source as a CI workaround. Verify the destination tree and execute the relevant CI before claiming parity. **Zero-step jobs are NOT_EXECUTED; host-only or source-free probes are not compiler-backed AttoLang guest receipts.** Move package/import names only after validated cutover.
