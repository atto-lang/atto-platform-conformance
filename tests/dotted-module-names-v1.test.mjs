// The fixtures, the contract and the recorded results agree. This runs no
// compiler; recorded results are in evidence/dotted-module-names-v1.json.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const contract = JSON.parse(read('contracts/dotted-module-names-v1.json'));
const evidence = JSON.parse(read('evidence/dotted-module-names-v1.json'));
const cases = contract.required_cases;

test('every fixture is listed once, with its expectation', () => {
  const files = ['pass', 'fail'].flatMap(kind =>
    readdirSync(new URL(`fixtures/dotted-module-names-v1/${kind}/`, root))
      .map(name => `fixtures/dotted-module-names-v1/${kind}/${name}`));
  assert.deepEqual(cases.map(item => item.path).sort(), files.sort());
  assert.equal(new Set(cases.map(item => item.id)).size, cases.length);
  for (const item of cases) {
    const source = read(item.path);
    assert.match(source, /^define module /m, item.id);
    const [, code] = source.match(/^\/\/ expect-error: (\w+)\n/) ?? [];
    if (item.kind === 'pass') {
      assert.ok(Number.isInteger(item.expected_exit), item.id);
      assert.equal(code, undefined, item.id);
    } else {
      assert.equal(item.expected_error, code ?? null, item.id);
    }
  }
});

test('recorded results name exact commits and match the contract', () => {
  for (const [backend, record] of Object.entries(evidence.backends)) {
    assert.match(record.compiler_commit, /^[0-9a-f]{40}$/, backend);
    assert.deepEqual(Object.keys(record.results).sort(), cases.map(item => item.id).sort(), backend);
    for (const item of cases) {
      const result = record.results[item.id];
      const label = `${backend} ${item.id}`;
      if (item.kind === 'pass') assert.equal(result.exit, item.expected_exit, label);
      else assert.equal(result.accepted, false, label);
      if (item.expected_error) assert.ok(result.diagnostic, label);
    }
  }
});
