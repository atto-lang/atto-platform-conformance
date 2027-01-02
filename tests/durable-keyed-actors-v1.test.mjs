import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const contract = load('../contracts/durable-keyed-actors-v1.json');
const evidence = load('../contracts/durable-keyed-actors-v1-evidence.json');
const profiles = Object.keys(evidence.runs).sort();
const text = (value) => typeof value === 'string' && value.trim().length > 15;

test('each case says what happens and what must follow', () => {
  contract.cases.forEach((one, i) => {
    assert.equal(one.id, `DK${String(i + 1).padStart(2, '0')}`);
    assert.ok(['storage', 'admission', 'upgrade', 'sharing', 'operations'].includes(one.group), one.id);
    assert.ok(text(one.given) && text(one.expected), one.id);
  });
});

test('each case has an entry for each backend, and no others', () => {
  assert.equal(evidence.registry, 'contracts/durable-keyed-actors-v1.json');
  assert.equal(contract.evidence, 'contracts/durable-keyed-actors-v1-evidence.json');
  assert.deepEqual(Object.keys(evidence.entries), contract.cases.map((one) => one.id));
  for (const [id, entry] of Object.entries(evidence.entries)) assert.deepEqual(Object.keys(entry).sort(), profiles, id);
});

test('a tested case names its test, and one that did not run says why', () => {
  for (const [id, entry] of Object.entries(evidence.entries))
    for (const [profile, { status, test: name, note }] of Object.entries(entry)) {
      assert.ok(evidence.status_vocabulary.includes(status), `${id} ${profile}`);
      if (status === 'TESTED') assert.ok(text(name), `${id} ${profile}: no test`);
      else assert.ok(name === undefined && text(note), `${id} ${profile}: no reason`);
    }
});

test('each backend names the run, the exact source and its pull requests', () => {
  for (const [profile, run] of Object.entries(evidence.runs)) {
    assert.match(run.run_url, /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/, profile);
    assert.match(run.source_repo, /^atto-lang\/atto-source\.[a-z]+$/, profile);
    assert.match(run.source_sha, /^[0-9a-f]{40}$/, profile);
    assert.ok(Number.isInteger(run.executed_material_steps) && run.executed_material_steps > 0, `${profile}: a run without steps is no evidence`);
    assert.ok(run.source_prs.length > 0 && run.source_prs.every(Number.isInteger), profile);
  }
});
