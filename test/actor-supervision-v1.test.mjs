import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const backends = ['java', 'llvm', 'cranelift', 'net', 'rs'];
const read = path => readFileSync(new URL('../' + path, import.meta.url));
const results = backends.map(b => JSON.parse(read('evidence/actor-supervision-v1/' + b + '.json')));
const hash = /^[a-f0-9]{64}$/;
const oid = /^[a-f0-9]{40}$/;
function verify(all) {
  assert.deepEqual(all.map(x => x.backend), backends);
  assert.equal(new Set(all.map(x => x.compiler.commit)).size, backends.length);
  for (const r of all) {
    for (const source of [r.compiler, r.fixtures]) {
      assert.equal(source.dirty, false);
      assert.match(source.commit, oid);
      assert.match(source.tree, oid);
    }
    assert.deepEqual(r.fixtures, all[0].fixtures);
    const java = r.backend === 'java';
    const native = ['llvm', 'cranelift'].includes(r.backend);
    if (native) assert.deepEqual(r.runtime, all[1].compiler);
    if (r.backend === 'net') {
      assert.match(r.compilerCore, hash);
      assert.match(r.httpRuntime, hash);
    }
    if (java) {
      assert.match(r.surefire, hash);
      assert.match(r.replay, hash);
      assert.equal(r.siblingTest, 'siblingsShareRestartBudget');
      assert.deepEqual(r.cycleTests, ['repeatedGroupRecovery(String)[1]', 'repeatedGroupRecovery(String)[2]']);
      assert.deepEqual(r.groupTests, [
        { mode: 'group', junit: 'transientGroups(String)[1]' },
        { mode: 'suffix', junit: 'transientGroups(String)[2]' },
      ]);
      assert.deepEqual(r.boundaries, [
        { row: 'single\t0,9999\t1\t2\t1\t1\tescalated', junit: 'replay(String)[6]' },
        { row: 'single\t0,10000\t1\t3\t1\t2\trunning', junit: 'replay(String)[7]' },
      ]);
    } else assert.match(r.compilerBinary, hash);
    const expected = ['supervisor-temporary', 'supervisor-escalation', 'supervisor-independent', 'reject-supervisor-status'];
    if (!java) expected.push('supervisor-budget', 'supervisor-expiry', 'supervisor-siblings', 'supervisor-group', 'supervisor-suffix', 'supervisor-group-cycles', 'supervisor-suffix-cycles');
    assert.deepEqual(r.cases.map(c => c.name), expected);
    for (const c of r.cases) {
      const bytes = read('fixtures/actor-api-v1/' + c.name + '.atto');
      assert.equal(c.sha256, createHash('sha256').update(bytes).digest('hex'));
      if (c.name === 'reject-supervisor-status') {
        if (java) assert.equal(c.junit, 'refuseInvalidMail(String)[20]');
        else assert.match(c.diagnostic, /E_SUPERVISOR/);
      } else if (java) {
        assert.equal(c.junit, 'askAndReplyUseCorrelatedOwnedRequests(String)[' + (15 + expected.indexOf(c.name)) + ']');
      } else {
        assert.match(c.binary, hash);
        if (native) {
          assert.match(c.object, hash);
          assert.deepEqual(c.exits, [1, 2, 4].map(carriers => ({ carriers, exit: 42 })));
        } else assert.equal(c.output, '42');
      }
    }
  }
}

test('supervisor failure, restart limit and expiry on five local targets', () => verify(results));
test('reject missing and inconsistent evidence', () => {
  for (const mutate of [
    a => a.pop(), a => a[1].compiler.dirty = true, a => a[0].boundaries.pop(), a => a[0].groupTests.pop(), a => a[0].cycleTests.pop(),
    a => a[1].cases[3].diagnostic = 'unrelated', a => a[0].cases[2].junit = a[0].cases[1].junit,
    a => a[1].cases[0].exits.pop(), a => a[2].runtime.tree = '0'.repeat(40),
    a => a[3].cases[1].output = '2', a => a[4].cases[2].sha256 = '0'.repeat(64),
  ]) {
    const copy = structuredClone(results);
    mutate(copy);
    assert.throws(() => verify(copy));
  }
});
