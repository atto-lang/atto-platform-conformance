import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const root = new URL('../fixtures/list-comprehension-v1/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', root)));
const registry = JSON.parse(readFileSync(new URL('../contracts/list-comprehension-targets-v1.json', import.meta.url)));
test('candidate source inventory and provenance', () => {
  assert.equal(manifest.status, 'CANDIDATE_SOURCE_NOT_EXECUTED');
  const ids = new Set();
  const paths = new Set();
  const targets = new Set(registry.cases.map(c => c.id));
  for (const c of manifest.cases) {
    assert.match(c.id, /^LC\d{2}$/);
    assert.ok(targets.has(c.id));
    assert.ok(!ids.has(c.id)); ids.add(c.id);
    assert.equal(c.path, c.id + '.atto');
    assert.ok(!paths.has(c.path)); paths.add(c.path);
    const bytes = readFileSync(new URL(c.path, root));
    const blob = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    assert.equal(blob, c.blob);
    assert.equal(c.status, 'NOT_EXECUTED');
    if (c.expected.kind === 'exit') assert.equal(c.expected.value, 42);
    else {
      assert.equal(c.expected.kind, 'compile_rejection');
      assert.ok(manifest.cases.some(p => p.id === c.expected.positive_control && p.expected.kind === 'exit'));
    }
  }
  assert.deepEqual([...paths].sort(), readdirSync(root).filter(p => p.endsWith('.atto')).sort());
  assert.deepEqual(manifest.backends, registry.backends);
  assert.ok(Object.values(manifest.backends).every(s => s === 'NOT_EXECUTED'));
});
