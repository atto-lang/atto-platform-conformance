import assert from 'node:assert/strict';
import { verify as check } from '../bin/verify-actor-api-v1.mjs';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const backends = ['java', 'llvm', 'cranelift', 'net', 'rs'];
const read = path => readFileSync(new URL('../' + path, import.meta.url));
const reports = backends.map(b => JSON.parse(read('evidence/actor-api-v1/' + b + '.json')));
const verify = rows => check(rows, true);

test('five local compiler receipts agree on all fourteen actor guests', () => verify(reports));
test('missing runs, dirty builds, stale inputs and false positives fail validation', () => {
  for (const mutate of [
    r => r.pop(), r => r[2].compiler.dirty = true, r => r[3].cases.pop(),
    r => r[0].cases[0].junit = r[0].cases[1].junit,
    r => r[1].cases[0].exits.pop(), r => r[4].cases[1].output = '0',
    r => r[2].cases[2].sha256 = '0'.repeat(64), r => r[3].cases.at(-1).diagnostic = 'timeout'
  ]) {
    const copy = structuredClone(reports);
    mutate(copy);
    assert.throws(() => verify(copy), assert.AssertionError);
  }
});
