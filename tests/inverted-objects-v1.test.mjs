import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const at = (path) => new URL(`../${path}`, import.meta.url);
const text = (path) => readFileSync(at(path), 'utf8');
const contract = JSON.parse(text('contracts/inverted-objects-v1.json'));
const evidence = JSON.parse(text('contracts/inverted-objects-v1-evidence.json'));
const names = (kind, end) => readdirSync(at(`${contract.fixtures}/${kind}`))
  .filter((file) => file.endsWith(end)).map((file) => file.slice(0, -end.length)).sort();

test('each program is described, and each accepted one has its output', () => {
  assert.deepEqual(names('pass', '.atto'), Object.keys(contract.pass).sort());
  assert.deepEqual(names('pass', '.out'), Object.keys(contract.pass).sort());
  assert.deepEqual(names('reject', '.atto'), Object.keys(contract.reject).sort());
});

test('the keyword is the only difference between objects and objects_apart', () => {
  const code = (name) => text(`${contract.fixtures}/pass/${name}.atto`).replace(/^(\/\/.*\n)+/, '');
  assert.equal(code('objects').replaceAll('inverted class', 'class').replaceAll('InvertedArray<', 'Array<'), code('objects_apart'));
  assert.notEqual(code('objects'), code('objects_apart'));
  assert.equal(text(`${contract.fixtures}/pass/objects.out`), text(`${contract.fixtures}/pass/objects_apart.out`));
});

test('each compiler has a result for each program, and says why if it is not the required one', () => {
  const programs = [...Object.keys(contract.pass), ...Object.keys(contract.reject)].sort();
  assert.deepEqual(Object.keys(evidence.results).sort(), Object.keys(evidence.sources).sort());
  for (const [compiler, results] of Object.entries(evidence.results)) {
    assert.match(evidence.sources[compiler].sha, /^[0-9a-f]{40}$/, compiler);
    assert.deepEqual(Object.keys(results).sort(), programs, compiler);
    for (const [name, { status, note }] of Object.entries(results)) {
      assert.ok(evidence.status_vocabulary.includes(status), `${compiler} ${name}`);
      assert.ok(status === 'AS_REQUIRED' || note?.length > 15, `${compiler} ${name}: no reason`);
    }
  }
});
