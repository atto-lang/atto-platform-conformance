# Protocol checks after the JVM split

Use JDK 25, Node 22 or newer and Maven. Run from the conformance repository. Each command needs a separate clean compiler checkout at the full Git revision under test.

```sh
bash ci/check-managed-sessions.sh java ../atto-source.java "$JAVA_SHA"
bash ci/check-managed-sessions.sh graal ../atto-source.graal "$GRAAL_SHA"
```

The gate checks the revision, rebuilds the compiler, and runs its protocol, equality and strict arithmetic tests. It also runs the ten shared strict i64 guard cases through the linked launcher on both sides. Each row below reports only its own evidence.

| Profile | Required observation |
| --- | --- |
| java/preflight and graal/preflight | 16 specific rejections and two runtime denials via the legacy static checker. Those programs use an empty actor with no receive handler. |
| java/frontend and graal/frontend | The ordinary launcher accepts seven complete programs and rejects 54 others with the specified diagnostics. |
| graal/truffle | The interpreter identifies itself inside the guest process. The seven programs run at thread settings 1 and 8 with exact stdout, status 42 and no unexpected stderr. |
| java/jvm | Separate direct compiler check below. Each emitted entry class must run from its class directory with the runtime classes and the source removed. |

The canonical source hashes, outputs and compiler errors are in `contracts/protocol-actors-v1.json`. Each checkout supplies the programs under `src/test/resources/protocol-actors-v1`. A missing, added or modified file fails validation. The two former prefix-only expectations for ignored replies require E_PROTOCOL_REPLY_REQUIRED. Update the manifest and both compiler corpora together when the contract changes.

The Java repository also contains a linked Truffle runtime. Its tests are useful regression coverage. Only the direct adapter exercises ActorProgramAotCli. Run the following after the Java build.

```sh
node bin/check-protocol-actors.mjs java/jvm ../atto-source.java
```

Direct lowering currently rejects RequestError. The command exits unsuccessfully on an unsupported program. The CI job covers front ends and interpreter execution while direct lowering is incomplete. Native Image, optimizing JIT and hybrid execution need their own evidence. The historical `java` key of `check-file-session.mjs` remains available to reproduce pre-split launcher runs.
