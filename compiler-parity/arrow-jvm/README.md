# Arrow borrowing and XOR on the JVM

The [workflow](../../.github/workflows/arrow-jvm.yml) pins the two compiler repositories separately. It uses [all 43 platform sources](../../contracts/arrow-borrow-v1.json) directly. Both lanes must produce 28 full integer results and reject 15 invalid programs with the expected ownership diagnostics.

These lanes also run the [same signed XOR programs](../../bin/xor-guests-v2.mjs) as the JavaScript scalar compiler, JavaScript worker and Forge scalar compiler. Six fixed and six mutable cases check the intermediate value and the restored input, including both signed endpoints. This covers these examples only.

| Lane | Execution | Denials |
| --- | --- | --- |
| java/jvm | Compile with StaticNominalAotCompiler. Invoke the generated class in another JVM with the polyglot API absent and compare the full return value. | Require a semantic diagnostic and no published output directory. |
| graal/truffle | Evaluate the guest in a fresh Truffle context with engine compilation disabled. | Require a semantic diagnostic in the production frontend. |

The split frontends use the two documented [category mappings](../../evidence/arrow-borrow-v1.json) for mutation and field transfer. Both must diagnose the outliving loan with E_LIFETIME. Native Image, optimized guest JIT, hybrid, and rollback or release on early exit require separate results.

Before execution, the workflow runs the pinned Rust profile checker and plans the adopted library roots against their own source layers. The current selection contains 90 core, 49 alloc, 37 std and five actor units. Seven negative controls exercise upward imports, actor and std separation, missing grants and an unadopted dependency. Planning records no runtime credit. Refresh counts and grants when reviewing a library pin change.
