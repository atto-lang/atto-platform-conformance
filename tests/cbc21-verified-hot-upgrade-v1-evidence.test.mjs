import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const load = p => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const registry = load('../contracts/cbc21-verified-hot-upgrade-v1.json');
const evidence = load('../contracts/cbc21-verified-hot-upgrade-v1-evidence.json');
const ids = new Set(registry.cases.map(c => c.id));
const PROFILES = new Set(['java-jvm', 'java-native-aot', 'rust-native', 'llvm-native', 'dotnet']);
const RUN = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/actions\/runs\/\d+$/;

test('evidence references registry cases and uses the evidence vocabulary only', () => {
  assert.equal(evidence.schema_version, 1);
  assert.deepEqual(evidence.status_vocabulary, ['TESTED', 'RUNTIME_ENFORCED', 'UNSUPPORTED', 'NOT_EXECUTED']);
  const seen = new Set();
  for (const e of evidence.entries) {
    assert.ok(ids.has(e.id), `${e.id} not in registry`);
    assert.ok(PROFILES.has(e.profile), `${e.id}: unknown profile ${e.profile}`);
    assert.ok(evidence.status_vocabulary.includes(e.status), `${e.id}: ${e.status}`);
    assert.ok(typeof e.notes === 'string' && e.notes.trim().length > 20, `${e.id}: notes required`);
    const key = `${e.id}/${e.profile}`;
    assert.ok(!seen.has(key), `duplicate ${key}`);
    seen.add(key);
  }
});

test('executed claims carry a non-zero-step run, exact source and named markers', () => {
  for (const e of evidence.entries.filter(x => x.status === 'TESTED' || x.status === 'RUNTIME_ENFORCED')) {
    assert.match(e.run_url, RUN, `${e.id}: run_url`);
    assert.ok(Number.isInteger(e.executed_material_steps) && e.executed_material_steps > 0, `${e.id}: zero-step jobs are not evidence`);
    assert.match(e.source_repo, /^atto-lang\/atto-source\.[a-z]+$/);
    assert.match(e.source_sha, /^[0-9a-f]{8,40}$/);
    assert.ok(Array.isArray(e.markers) && e.markers.length > 0 && e.markers.every(m => m.trim()), `${e.id}: markers`);
  }
});

test('exclusions are reasoned and make no execution claim', () => {
  for (const e of evidence.entries.filter(x => x.status === 'UNSUPPORTED' || x.status === 'NOT_EXECUTED')) {
    assert.equal(e.run_url, undefined, `${e.id}: exclusion must not cite a run as proof`);
    assert.equal(e.markers, undefined);
  }
});

test('partial coverage is stated, never silently promoted', () => {
  // HU08's reverse-migrator branch and the compile-time HU02 obligation are not executed.
  const hu08 = evidence.entries.find(e => e.id === 'HU08' && e.profile === 'llvm-native');
  assert.match(hu08.notes, /NOT_EXECUTED/);
  const hu02 = evidence.entries.find(e => e.id === 'HU02' && e.profile === 'llvm-native');
  assert.notEqual(hu02.status, 'TESTED', 'runtime staging refusal is not compile-time admission');
  for (const a of evidence.assertions_not_tested) assert.ok(!evidence.entries.some(e => e.id === a.obligation));
});

test('the target registry itself remains unpromoted', () => {
  for (const c of registry.cases) assert.equal(c.status, 'NOT_EXECUTED');
});
