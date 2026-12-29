// Callable lifecycle qualification matrix: completeness only.
// This is NOT guest execution and does NOT qualify any backend.
// Every case remains UNQUALIFIED until exact-head guest/diagnostic
// evidence is recorded per backend and scheduling mode.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const m = JSON.parse(readFileSync(new URL('../fixtures/callable-lifecycle-v1/matrix.json', import.meta.url), 'utf8'));

test('matrix is unqualified and covers all backends and scheduling modes', () => {
  assert.equal(m.status, 'UNQUALIFIED');
  assert.deepEqual(m.backends, ['java', 'rust', 'llvm', 'net', 'cranelift', 'js', 'forge', 'wasmtime']);
  assert.deepEqual(m.schedulingModes, ['single-threaded', 'multithreaded']);
  assert.match(m.evidenceRule, /exact head/);
});

test('every case has a kind, expectation and evidence target', () => {
  const ids = new Set();
  for (const c of m.cases) {
    assert.ok(c.id && !ids.has(c.id), `duplicate/missing id ${c.id}`); ids.add(c.id);
    assert.ok(['positive', 'negative'].includes(c.kind), c.id);
    assert.ok(c.expected, c.id);
    if (c.kind === 'negative') assert.ok(c.diagnostic, `${c.id} needs a diagnostic code`);
    else assert.equal(c.diagnostic, null, `${c.id} positive cases carry no diagnostic`);
  }
  assert.ok(m.cases.length >= 12);
});

test('required lifecycle cases from #2359 are present', () => {
  const ids = new Set(m.cases.map((c) => c.id));
  for (const id of ['zero-calls-exact-once-drop', 'repeated-consuming-call', 'exactly-once-missing-branch',
    'escaping-borrow', 'concurrent-retirement-active-call', 'late-admission-after-fence',
    'foreign-retention-unbounded-borrow', 'cancellation-before-start', 'evaluation-order-preserved',
    'optimizer-preserves-retirement']) assert.ok(ids.has(id), id);
});
