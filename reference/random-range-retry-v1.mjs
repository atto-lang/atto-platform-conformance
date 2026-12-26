import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Host reference only. No production entropy, guest execution or RNG selection.
function sample(domain, bound, budget, draw) {
  let draws = 0;
  const result = (status, value = null) => ({status, value, draws});
  if (!Number.isSafeInteger(domain) || domain < 2 || domain > 4294967296 ||
      !Number.isSafeInteger(bound) || bound < 1 || bound > domain) return result('INVALID_BOUND');
  if (!Number.isSafeInteger(budget) || budget < 1 || budget > 64) return result('INVALID_BUDGET');
  const m = BigInt(domain), b = BigInt(bound), cutoff = m - m % b;
  while (draws < budget) {
    ++draws;
    const word = draw();
    if (word === null) return result('ENTROPY_UNAVAILABLE');
    if (!Number.isSafeInteger(word) || word < 0 || word >= domain) return result('INVALID_WORD');
    const x = BigInt(word);
    if (x < cutoff) return result('OK', Number(x % b));
  }
  return result('RETRY_EXHAUSTED');
}

const doc = JSON.parse(readFileSync(new URL('../contracts/random-range-retry-v1.json', import.meta.url), 'utf8'));
assert.equal(doc.schema, 'atto.random-range.retry.v1');
assert.equal(doc.status, 'TARGET_NOT_EXECUTED');
assert.equal(doc.profiles.length, 13);
assert.equal(new Set(doc.profiles.map(p => p.profile)).size, 13);
assert(doc.profiles.every(p => p.execution === 'NOT_EXECUTED'));
assert.equal(doc.vectors.length, 14);
assert.equal(new Set(doc.vectors.map(v => v.id)).size, 14);
for (const v of doc.vectors) {
  let calls = 0;
  const actual = sample(v.domain, v.bound, v.budget, () => {
    assert(calls < v.words.length, `${v.id}: unexpected draw`);
    return v.words[calls++];
  });
  assert.deepEqual(actual, v.expect, v.id);
  assert.equal(calls, v.expect.draws, v.id);
}
let sequences = 0, combinations = 0, exhausted = 0;
for (const m of [2, 4, 8]) for (let b = 1; b <= m; b++) for (let k = 1; k <= 4; k++) {
  const counts = Array(b).fill(0);
  let failures = 0;
  for (let z = 0; z < m ** k; z++) {
    let remaining = z;
    const actual = sample(m, b, k, () => {
      const word = remaining % m;
      remaining = Math.floor(remaining / m);
      return word;
    });
    if (actual.status === 'OK') counts[actual.value]++;
    else { assert.equal(actual.status, 'RETRY_EXHAUSTED'); assert.equal(actual.draws, k); failures++; }
    sequences++;
  }
  assert(counts.every(n => n === counts[0]));
  assert.equal(failures, (m % b) ** k);
  assert.equal(counts.reduce((a, n) => a + n, 0) + failures, m ** k);
  combinations++;
  exhausted += failures;
}
assert.deepEqual([sequences, combinations, exhausted], [38860, 56, 188]);
assert.deepEqual(sample(4, 3, 1, () => 3), {status:'RETRY_EXHAUSTED',value:null,draws:1});
assert.deepEqual(sample(4, 3, 1, () => NaN), {status:'INVALID_WORD',value:null,draws:1});
assert.deepEqual(sample(4, 3, 1, () => 1.5), {status:'INVALID_WORD',value:null,draws:1});
console.log(`HOST_REFERENCE_ONLY vectors=${doc.vectors.length} sequences=${sequences} combinations=${combinations} exhausted=${exhausted} GUEST_CONFORMANCE=NOT_EXECUTED`);
