// The fixtures and the contract agree, and only the two cases about signatures
// write an ownership operator in one. This runs no compiler; recorded compiler
// results are in evidence/call-site-ownership-v1.json.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const contract = JSON.parse(read('contracts/call-site-ownership-v1.json'));
const evidence = JSON.parse(read('evidence/call-site-ownership-v1.json'));
const cases = contract.required_cases;

test('every fixture is listed once, with its expectation', () => {
  const files = ['pass', 'fail'].flatMap(kind =>
    readdirSync(new URL(`fixtures/call-site-ownership-v1/${kind}/`, root))
      .map(name => `fixtures/call-site-ownership-v1/${kind}/${name}`));
  assert.deepEqual(cases.map(item => item.path).sort(), files.sort());
  assert.equal(new Set(cases.map(item => item.id)).size, cases.length);
  for (const item of cases) {
    const [, code] = read(item.path).match(/^\/\/ expect-error: (\w+)\n/) ?? [];
    if (item.kind === 'pass') {
      assert.ok(Number.isInteger(item.expected_exit), item.id);
      assert.equal(code, undefined, item.id);
    } else {
      assert.equal(item.expected_error, code ?? null, item.id);
    }
  }
});

test('signatures contain no ownership operator', () => {
  const signature = /(?:\bfnc \w+|\bconstructor|\b(?:accept|bump))\(([^)]*)\)(?= *[:{])/g;
  for (const item of cases) {
    const parameters = [...read(item.path).matchAll(signature)].map(match => match[1]);
    assert.ok(parameters.length > 0, item.id);
    const written = parameters.some(list => /\b(?:borrow|take|share|copy)!/.test(list));
    assert.equal(written, ['operator_after_rebind', 'take_in_signature'].includes(item.id), item.id);
  }
});

test('the escaping task owns its argument and uses the async contract', () => {
  const item = cases.find(c => c.id === 'task_outlives_its_caller');
  assert.equal(item.expected_exit, 42);
  const source = read(item.path);
  assert.match(source, /return\s+task\s*\{\s*return\s+later\(take!\s+a\);\s*\};/);
  assert.match(source, /await\s+start\(\)/);
  const asyncContract = JSON.parse(read(contract.task_contract));
  assert.ok(asyncContract.requirements.A02);
  assert.ok(asyncContract.requirements.A05);
  const prior = evidence.historical_fixtures[item.id];
  assert.notEqual(createHash('sha256').update(source).digest('hex'), prior.source_sha256);
});

test('historical results name exact commits and preserve the expected values', () => {
  for (const [backend, record] of Object.entries(evidence.backends)) {
    assert.match(record.compiler_commit, /^[0-9a-f]{40}$/, backend);
    assert.deepEqual(Object.keys(record.results).sort(), cases.map(item => item.id).sort(), backend);
    for (const item of cases) {
      const result = record.results[item.id];
      const label = `${backend} ${item.id}`;
      if (record.not_conforming?.[item.id]) continue;
      if (item.kind === 'pass') assert.equal(result.exit, item.expected_exit, label);
      else {
        assert.equal(result.accepted, false, label);
        if (item.expected_error) assert.ok(result.diagnostic.includes(item.expected_error.replace(/^E_/, '')), label);
      }
    }
  }
});
