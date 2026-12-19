// HOST_REFERENCE_ONLY. The trusted context must come from a separate verifier;
// this gate checks bindings, not a solver certificate or compiler implementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const fields = ['source', 'hir', 'query', 'dependencies', 'assumptions', 'checker', 'policy', 'target', 'numeric_mode'];
function admit(receipt, trusted, artifact) {
  if (!receipt || !trusted || !Buffer.isBuffer(artifact)) return false;
  if (receipt.schema !== 'atto.proof-binding.reference.v1' || trusted.revoked !== false) return false;
  if (typeof trusted.obligation !== 'string' || !trusted.obligation || receipt.obligation !== trusted.obligation) return false;
  for (const f of fields) if (!digest(trusted[f]) || receipt[f] !== trusted[f]) return false;
  if (!digest(trusted.artifact) || receipt.artifact !== trusted.artifact || sha(artifact) !== trusted.artifact) return false;
  // Only the independently established result authorizes erasure. No receipt-only status.
  return trusted.verdict === 'PROVED' && trusted.certificate_checked === true && receipt.verdict === 'PROVED';
}
const artifact = Buffer.from('example AOT artifact, not executable');
const trusted = { obligation: 'O3', artifact: sha(artifact), verdict: 'PROVED', certificate_checked: true, revoked: false,
  ...Object.fromEntries(fields.map(f => [f, sha(f)])) };
const receipt = { schema: 'atto.proof-binding.reference.v1', obligation: trusted.obligation,
  artifact: trusted.artifact, verdict: 'PROVED', ...Object.fromEntries(fields.map(f => [f, trusted[f]])) };
test('matching independently checked receipt', () => assert.equal(admit(receipt, trusted, artifact), true));
for (const field of [...fields, 'artifact']) {
  test(`reject mismatched ${field}`, () => assert.equal(admit({...receipt, [field]: sha('wrong')}, trusted, artifact), false));
  test(`reject absent trusted ${field}`, () => assert.equal(admit(receipt, {...trusted, [field]: undefined}, artifact), false));
}
for (const verdict of ['UNKNOWN', 'SKIPPED', 'FAILED', 'SAT', 'TIMEOUT', undefined]) {
  test(`reject trusted verdict ${verdict}`, () => assert.equal(admit(receipt, {...trusted, verdict}, artifact), false));
}
test('reject unverified certificate', () => assert.equal(admit(receipt, {...trusted, certificate_checked: false}, artifact), false));
test('reject revoked checker', () => assert.equal(admit(receipt, {...trusted, revoked: true}, artifact), false));
test('reject missing revocation decision', () => assert.equal(admit(receipt, {...trusted, revoked: undefined}, artifact), false));
test('reject changed artifact bytes', () => assert.equal(admit(receipt, trusted, Buffer.from('other')), false));
test('reject obligation substitution', () => assert.equal(admit({...receipt, obligation: 'O4'}, trusted, artifact), false));
test('reject missing trusted context', () => assert.equal(admit(receipt, null, artifact), false));
test('reject receipt claiming unknown', () => assert.equal(admit({...receipt, verdict: 'UNKNOWN'}, trusted, artifact), false));
test('reject wrong schema', () => assert.equal(admit({...receipt, schema: 'v0'}, trusted, artifact), false));
