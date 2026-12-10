# CBC affine VC checker — local model receipt
Executed Node.js 22.16.0: node --test tests/cbc-affine-vc-v1.test.mjs tests/cbc-affine-vc-v1-generated.test.mjs.
3/3 Node subtests passed: 26 directed cases, 5,625 generated correct combination certificates, 5,625 corrupted certificates rejected, 455,625 bounded input-pair evaluations (asserted implication whenever the point satisfies both assumptions), 9 canonical token/shape regressions. Exact executed file Git blob identities:
- formal/cbc-affine-vc-v1.mjs dda02ea71a445a18ccdd0a8e9f983a42b8ca8449
- tests/cbc-affine-vc-v1.test.mjs f16f27b272af5ee357ccab29f7999da80174fffc
- tests/cbc-affine-vc-v1-generated.test.mjs 49f0961ace9010b8b918e8fd8494184f792fcf05
This is local host checker and bounded oracle evidence, not exact-head Actions, solver completeness, compiler correctness or guest execution. No target registry status elevated. Reference checker consumes decoded JSON; transport byte/depth/duplicate-key validation and authenticated expected-VC binding remain outstanding.
