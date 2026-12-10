// Host-side native smoke evidence completion. Does not authenticate execution.
import assert from 'node:assert/strict';
const digest = x => typeof x === 'string' && /^(?!0{64}$)[a-f0-9]{64}$/.test(x);
export function requireCompleteNativeCases(cases, results) {
  assert.equal(cases.length, 9, 'expected nine canonical cases');
  assert.equal(results.length, cases.length, 'incomplete case results');
  const byId = new Map(results.map(r => [r.id, r]));
  assert.equal(byId.size, cases.length, 'duplicate result identity');
  const artifacts = new Map();
  for (const c of cases) {
    const r = byId.get(c.id);
    assert.ok(r && r.result === 'passed' && r.source_blob_sha === c.git_blob_sha, 'case identity mismatch: ' + c.id);
    byId.delete(c.id);
    if (c.kind === 'compiled_guest') {
      assert.ok(r.guest_executed === true && r.deterministic === true &&
        r.artifact_format === 'ELF64-x86_64' && digest(r.artifact_sha256) &&
        digest(r.source_sha256) && Number.isInteger(r.process_exit) &&
        r.process_exit >= 0 && r.process_exit <= 255 &&
        String(r.process_exit) === c.expected_main_i64 &&
        !Object.hasOwn(r, 'no_artifact') && !Object.hasOwn(r, 'diagnostic_code'), 'invalid positive witness: ' + c.id);
      if (artifacts.has(r.artifact_sha256)) assert.equal(artifacts.get(r.artifact_sha256), r.process_exit, 'artifact has conflicting outputs');
      artifacts.set(r.artifact_sha256, r.process_exit);
    } else {
      assert.ok(c.kind === 'no_artifact' && r.guest_executed === false && r.no_artifact === true &&
        typeof r.diagnostic_code === 'string' && /^E_[A-Z0-9_]+$/.test(r.diagnostic_code) &&
        !Object.hasOwn(r, 'artifact_sha256') && !Object.hasOwn(r, 'process_exit'), 'invalid negative witness: ' + c.id);
    }
  }
  assert.equal(byId.size, 0, 'unexpected result');
}
