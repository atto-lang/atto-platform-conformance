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

test('complete programs preserve the snippets and ordered output oracles', () => {
  const snippets = JSON.parse(readFileSync(new URL('../contracts/list-comprehension-source-candidates-v1.json', import.meta.url)));
  const ids = ['LC01','LC02','LC03','LC04','LC05','LC06','LC07','LC11','LC12','LC13','LC14','LC27','LC15','LC28','LC29','LC30','LC31','LC16','LC32'];
  assert.deepEqual(manifest.cases.map(c => c.id), ids);
  assert.deepEqual(snippets.cases.map(c => c.id), ids);
  for (const [index, c] of manifest.cases.entries()) {
    const snippet = snippets.cases[index];
    const program = readFileSync(new URL(c.path, root), 'utf8');
    assert.doesNotMatch(program, /==|!=|%/, c.id);
    assert.equal(snippet.status, 'NOT_EXECUTED');
    const indent = ['LC15','LC27','LC28'].includes(c.id) ? '    ' : '  ';
    assert.ok(program.includes(indent + snippet.source.replaceAll('\n', '\n' + indent) + '\n'), c.id);
    if (index < 7 || ['LC27','LC28','LC30','LC31'].includes(c.id)) {
      assert.equal(c.expected.kind, 'exit');
      assert.equal(snippet.expected.kind, 'ordered_values');
      const values = snippet.expected.values.join(', ');
      const name = c.id === 'LC27' ? 'selected' : 'result';
      assert.ok(program.endsWith(indent + 'val List<int> expected = [' + values + '];\n' + indent + 'return if ' + name + ' eq expected then 42 else 1 fi;\n}\n'), c.id);
    } else {
      assert.equal(c.expected.kind, 'compile_rejection');
      assert.deepEqual(c.expected, snippet.expected);
      assert.equal(c.expected.positive_control, ({ LC15: 'LC28', LC11: 'LC05', LC29: 'LC01', LC16: 'LC31', LC32: 'LC31' })[c.id] ?? 'LC02');
    }
  }
});

test('list comprehension candidates cover all three spellings, with a separate mixed literal rejection', () => {
  const heads = new Set();
  assert.equal(manifest.spec, 'atto-lang/atto-spec#1168');
  assert.equal(registry.spec, manifest.spec);
  for (const c of manifest.cases) {
    const program = readFileSync(new URL(c.path, root), 'utf8');
    if (c.id === 'LC14') {
      assert.match(program, /result = \[0, x for x in xs\];/);
      assert.equal(c.expected.kind, 'compile_rejection');
      continue;
    }
    if (c.id === 'LC27') {
      assert.match(program, /val flags = list! for x in xs, -> x > 1;/);
      assert.match(program, /val selected = list! for b in flags, when b, for n in \[2, 1\], -> n \* 3;/);
      continue;
    }
    const head = program.match(/result = (list!|std\.comprehension[!(])\s*for /);
    assert.ok(head, c.id);
    assert.match(program, /, -> /);
    if (c.expected.kind === 'exit') heads.add(head[1]);
  }
  assert.deepEqual(heads, new Set(['list!', 'std.comprehension!', 'std.comprehension(']));
});

test('LC15 changes only the post-move read relative to LC28', () => {
  const program = id => readFileSync(new URL(id + '.atto', root), 'utf8');
  const control = program('LC28');
  assert.match(control, /for xs in take! xs,/);
  assert.match(control, /return if result eq expected/);
  assert.equal(program('LC15'), control.replace('return if result eq', 'return if xs eq'));
  assert.equal(manifest.cases.find(c => c.id === 'LC15').expected.diagnostic, 'E_LIST_USE_AFTER_MOVE');
});

test('direct Java and Truffle receive independent execution records', () => {
  for (const name of ['java', 'graal', 'llvm']) assert.ok(Object.hasOwn(manifest.backends, name));
  const c = manifest.cases.find(c => c.id === 'LC29');
  assert.equal(c.expected.diagnostic, 'E_LIST_EMPTY_SOURCE');
  assert.match(readFileSync(new URL(c.path, root), 'utf8'), /for x in \[\], -> x/);
});

test('new generator rejections isolate one change from the same working program', () => {
  const candidates = JSON.parse(readFileSync(new URL('../contracts/list-comprehension-source-candidates-v1.json', import.meta.url)));
  const source = id => candidates.cases.find(c => c.id === id).source;
  assert.equal(source('LC16'), source('LC31').replace('-> when * 0b1_0', '-> borrow! when'));
  assert.equal(source('LC32'), source('LC31').replace('borrow! xs', 'borrow!xs'));
});
