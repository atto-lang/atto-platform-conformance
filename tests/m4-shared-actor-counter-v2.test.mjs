// Contract and source checks only. These tests do not run a compiled guest.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const text = path => readFile(new URL(path, root), 'utf8');
const json = async path => JSON.parse(await text(path));
const gitBlob = source => createHash('sha1')
  .update(`blob ${Buffer.byteLength(source)}\0`).update(source).digest('hex');

const v1 = await json('contracts/m4-shared-actor-counter-v1.json');
const v2 = await json('contracts/m4-shared-actor-counter-v2.json');

test('version 2 pins its exact source', async () => {
  assert.equal(v2.version, 2);
  assert.equal(v2.supersedes, 'contracts/m4-shared-actor-counter-v1.json');
  assert.equal(gitBlob(await text(v2.fixture)), v2.source_git_blob_sha);
  assert.notEqual(v2.source_git_blob_sha, v1.source_git_blob_sha);
});

test('only the serial marker, the state access and the two stop statements changed', async () => {
  const before = await text(v1.fixture);
  const after = await text(v2.fixture);
  assert.deepEqual(after.match(/^  stop! \w+;$/gm), ['  stop! first;', '  stop! second;']);
  assert.equal(after.match(/^define serial actor Counter as \{$/gm).length, 1);
  const asVersion1 = [
    ['stop! first', 'stop first'],
    ['stop! second', 'stop second'],
    ['define serial actor', 'define actor'],
    ['state { let int total = 0; }', 'let total: int = 0;'],
    ['self.handle_state(critical-write |s| -> { s.total = s.total + increment; });', 'total = total + increment;'],
    ['self.handle_state(critical-read |s| -> s.total)', 'total'],
  ].reduce((source, [now, then]) => {
    assert.equal(source.split(now).length, 2, now);
    return source.replace(now, then);
  }, after);
  assert.equal(asVersion1, before);
});

test('the program and its expected results are the same', () => {
  for (const key of ['schema', 'scope', 'actor_kind', 'actor_instances', 'operations', 'expected',
    'required_evidence', 'claim_levels']) assert.deepEqual(v2[key], v1[key], key);
});

test('version 2 does not borrow evidence from version 1', () => {
  assert.deepEqual(Object.keys(v2.backend_evidence), Object.keys(v1.backend_evidence));
  for (const [backend, record] of Object.entries(v2.backend_evidence)) {
    if (backend === 'wasm') assert.equal(record.status, 'UNSUPPORTED_ACTOR_ABI');
    else assert.deepEqual(record, { status: 'NOT_EXECUTED' }, backend);
  }
});
