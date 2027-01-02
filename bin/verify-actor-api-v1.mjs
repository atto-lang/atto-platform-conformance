import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const profiles = ['graal', 'llvm', 'cranelift', 'net', 'rs', 'forge', 'wasm'];
const positive = ['typed-ask', 'correlated', 'stopped', 'deadline', 'mailbox'];
const negative = ['reject-bare-handler', 'reject-request-type', 'reject-reply-type',
  'reject-timeout-type', 'reject-timeout-positional', 'reject-mailbox-zero', 'reject-mailbox-drop',
  'reject-mailbox-duplicate', 'reject-mailbox-type'];
const read = path => readFileSync(new URL('../' + path, import.meta.url));

const hash = /^[a-f0-9]{64}$/;
const oid = /^[a-f0-9]{40}$/;
export function checkAdmission(c) {
  const a = c.admission;
  assert.equal(a.schemaVersion, 1);
  assert.equal(a.profile, 'atto.actor-api-worker-v1');
  assert.equal(a.sha256, c.binary);
  assert.equal(a.entry, 'main');
  assert.ok(Number.isInteger(a.bytes) && a.bytes > 0 && a.bytes <= 1048576);
  assert.equal(a.memoryInitialPages, 1);
  assert.equal(a.memoryMaximumPages, 4096);
  assert.equal(a.imports, c.name === 'deadline' ? 1 : 0);
  assert.equal(a.hostCapabilities, a.imports);
}
export function verify(results, historical = false) {
  const backends = historical ? ['java', 'llvm', 'cranelift', 'net', 'rs'] : profiles;
  assert.deepEqual(results.map(r => r.backend), backends);
  assert.equal(new Set(results.map(r => r.compiler.commit)).size, historical ? 5 : 6);
  if (!historical) {
    const [, , , , rs, , wasm] = results;
    assert.deepEqual(wasm.compiler, rs.compiler);
    assert.equal(wasm.runtime.dirty, false);
    assert.match(wasm.runtime.tree, oid);
    assert.match(wasm.runtime.commit, oid);
    assert.ok(results.every(r => r.compiler.commit !== wasm.runtime.commit));
    for (const i of positive.keys()) assert.equal(wasm.cases[i].binary, rs.cases[i].binary);
  }
  for (const r of results) {
    assert.deepEqual(r.fixtures, results[0].fixtures);
    for (const source of [r.fixtures, r.compiler]) {
      assert.equal(source.dirty, false);
      assert.match(source.commit, oid);
      assert.match(source.tree, oid);
    }
    const native = ['llvm', 'cranelift'].includes(r.backend);
    if (native) assert.deepEqual(r.runtime, results[1].compiler);
    const java = r.backend === (historical ? 'java' : 'graal');
    assert.match(java ? r.surefire : r.compilerBinary, hash);
    assert.deepEqual(r.cases.map(c => c.name), [...positive, ...negative]);
    for (const c of r.cases) {
      const input = read('fixtures/actor-api-v1/' + c.name + '.atto');
      assert.equal(c.sha256, createHash('sha256').update(input).digest('hex'));
      const reject = negative.includes(c.name);
      if (java) {
        const method = reject ? 'refuseInvalidMail' : 'askAndReplyUseCorrelatedOwnedRequests';
        const index = (reject ? negative : positive).indexOf(c.name) + 1;
        assert.equal(c.junit, method + '(String)[' + index + ']');
      } else if (reject) {
        assert.match(c.diagnostic, /E_NOMINAL_SOURCE|NET_NOMINAL_(ACTOR|TYPE|PARSE|SYNTAX)/);
        if (c.name === 'reject-timeout-positional') assert.match(c.diagnostic, /timeout_ms/);
        if (c.name === 'reject-mailbox-type') assert.match(c.diagnostic, /bool|message does not match/i);
        if (c.name === 'reject-mailbox-drop') assert.match(c.diagnostic, /reject|overflow/i);
        if (['reject-mailbox-zero', 'reject-mailbox-duplicate'].includes(c.name)) assert.match(c.diagnostic, /E_MAILBOX/);
        if (c.name === 'reject-timeout-type') assert.match(c.diagnostic, /bool/i);
      } else {
        assert.match(c.binary, hash);
        if (r.backend === 'wasm') checkAdmission(c);
        if (native) {
          assert.match(c.object, hash);
          assert.deepEqual(c.exits, [1, 2, 4].map(carriers => ({ carriers, exit: 42 })));
        } else assert.equal(c.output, '42');
      }
    }
  }
}

// Always require every live profile. Legacy results are exercised only by the historical test.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const results = process.argv.slice(2).map(file => JSON.parse(readFileSync(file)));
  verify(results);
  for (const mutate of [
    r => r.pop(), r => r[0].backend = 'java', r => r[5].cases.pop(),
    r => r[5].cases.at(-1).diagnostic = 'failed', r => r[6].runtime.dirty = true,
    r => r[6].cases[0].admission.sha256 = '0'.repeat(64),
    r => r[6].cases[3].admission.imports = 0, r => r[6].cases[1].admission.memoryMaximumPages++,
    r => r[4].cases[1].binary = '0'.repeat(64)
  ]) {
    const copy = structuredClone(results);
    mutate(copy);
    assert.throws(() => verify(copy), assert.AssertionError);
  }
  console.log('Verified 98 observations across 7 execution profiles and rejected 9 mutations');
}
