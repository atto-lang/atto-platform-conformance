// Checks the files only. No guest runs here: the evidence names the runs that did.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
const BASE = new URL('fixtures/tenant-vm-shared-core-v1/', ROOT);
const read = name => readFileSync(new URL(name, BASE), 'utf8');
const rows = name => read(name).split('\n').filter(line => line && !line.startsWith('#')).map(line => line.split('\t'));
const manifest = JSON.parse(read('manifest.json'));

test('every file is the one that the manifest pins, and no other file is there', () => {
  assert.match(manifest.source_sha, /^[0-9a-f]{40}$/);
  for (const [name, { sha256 }] of Object.entries(manifest.files)) {
    assert.equal(createHash('sha256').update(readFileSync(new URL(name, BASE))).digest('hex'), sha256, name);
  }
  const found = readdirSync(BASE, { recursive: true, withFileTypes: true }).filter(e => e.isFile())
    .map(e => `${e.parentPath ?? e.path}/${e.name}`.split('/tenant-vm-shared-core-v1/')[1].replace(/^\/+/, ''));
  assert.deepEqual(found.sort(), [...Object.keys(manifest.files), 'README.md', 'manifest.json'].sort());
});

test('actor cases name a guest that exists and one answer for each message', () => {
  const STATUS = /^(GuestError|ActorRestarted|ActorTerminated)$/;
  for (const [table, folder, value] of [
    ['scalar-cases.tsv', 'scalar', /^(-?\d+|hex:([0-9a-f]{2})+)$/],
    ['typed-cases.tsv', 'typed', null],
  ]) {
    const names = new Set();
    const used = new Set();
    for (const row of rows(table)) {
      assert.equal(row.length, 7, `${table}: ${row[0]}`);
      const [name, guest, kind, deadline, messages, answers, end] = row;
      assert.ok(!names.has(name), `${name} is there twice`);
      names.add(name);
      const file = guest.replace(/^typed_/, '');
      used.add(`${file}.atto`);
      assert.ok(existsSync(new URL(`guests/${folder}/${file}.atto`, BASE)), `${name}: no guest ${guest}`);
      assert.match(kind, /^\d+$/);
      assert.ok(Number(deadline) > 0);
      assert.equal(end, 'None');
      const sent = messages.split(' ');
      const got = answers.split(' ');
      assert.equal(sent.length, got.length, `${name}: one answer for each message`);
      for (const answer of got) {
        if (STATUS.test(answer) || answer === 'empty') continue;
        if (value) assert.match(answer, value, name);
        else if (!answer.startsWith('hex:')) assert.doesNotThrow(() => JSON.parse(answer), `${name}: ${answer}`);
      }
    }
    assert.deepEqual([...used].sort(), readdirSync(new URL(`guests/${folder}/`, BASE)).sort(), 'every guest is used');
  }
});

test('the frames and the attacks are complete rows', () => {
  for (const [type, shape, json, hex, back] of rows('typed-frames.tsv')) {
    assert.ok(type && shape && back, type);
    JSON.parse(json);
    if (back !== '=') JSON.parse(back);
    assert.match(hex, /^9402d94d6174746f2e747970652e76312e([0-9a-f]{2})+$/, type);
  }
  const attacks = rows('attack-cases.tsv');
  assert.ok(attacks.some(row => row.includes('@peer')), 'one attack is aimed at the neighbour');
  for (const row of attacks) {
    assert.equal(row.length, 8, row[0]);
    assert.ok(!row[5].split(',').includes('Ok') || row[6] === '-', `${row[0]}: a tenant that answered is not ended`);
  }
});
