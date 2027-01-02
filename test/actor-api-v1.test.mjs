import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const backends = ['java', 'llvm', 'cranelift', 'net', 'rs'];
const positive = ['typed-ask', 'correlated', 'stopped', 'deadline', 'mailbox', 'timers', 'timer-after', 'timer-periodic', 'timer-idle', 'pipe-self', 'watch', 'directory', 'behavior', 'supervisor-child'];
const negative = ['reject-bare-handler', 'reject-request-type', 'reject-reply-type',
  'reject-timeout-type', 'reject-timeout-positional', 'reject-mailbox-zero', 'reject-mailbox-drop',
  'reject-mailbox-duplicate', 'reject-mailbox-type', 'reject-timer-type', 'reject-timer-name', 'reject-pipe-source', 'reject-pipe-mail', 'reject-watch-arity', 'reject-directory-type', 'reject-behavior-type', 'reject-behavior-family', 'reject-supervisor-child', 'reject-policy-parens'];
const read = path => readFileSync(new URL('../' + path, import.meta.url));
const reports = backends.map(b => JSON.parse(read('evidence/actor-api-v1/' + b + '.json')));
const hash = /^[a-f0-9]{64}$/;
const oid = /^[a-f0-9]{40}$/;
function verify(results) {
  assert.deepEqual(results.map(r => r.backend), backends);
  assert.equal(new Set(results.map(r => r.compiler.commit)).size, backends.length);
  for (const r of results) {
    assert.deepEqual(r.fixtures, results[0].fixtures);
    for (const source of [r.fixtures, r.compiler]) {
      assert.equal(source.dirty, false);
      assert.match(source.commit, oid);
      assert.match(source.tree, oid);
    }
    const native = ['llvm', 'cranelift'].includes(r.backend);
    if (native) assert.deepEqual(r.runtime, results[1].compiler);
    const java = r.backend === 'java';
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
        assert.match(c.diagnostic, /E_NOMINAL_SOURCE|NET_NOMINAL_(ACTOR|TYPE|SYNTAX)/);
        if (c.name === 'reject-timeout-positional') assert.match(c.diagnostic, /timeout_ms/);
        if (c.name === 'reject-mailbox-type') assert.match(c.diagnostic, /bool|message does not match/i);
        if (c.name === 'reject-mailbox-drop') assert.match(c.diagnostic, /reject|overflow/i);
        if (['reject-mailbox-zero', 'reject-mailbox-duplicate'].includes(c.name)) assert.match(c.diagnostic, /E_MAILBOX/);
        if (c.name.startsWith('reject-behavior-')) assert.match(c.diagnostic, /E_ACTOR_BEHAVIOR/);
        if (c.name === 'reject-supervisor-child') assert.match(c.diagnostic, /E_SUPERVISOR_CHILD/);
        if (c.name === 'reject-policy-parens') assert.match(c.diagnostic, /E_SUPERVISOR/);
        if (c.name === 'reject-directory-type') assert.match(c.diagnostic, /string|text/i);
        if (c.name === 'reject-watch-arity') assert.match(c.diagnostic, /E_ACTOR_WATCH/);
        if (c.name === 'reject-pipe-source') assert.match(c.diagnostic, /future/i);
        if (c.name === 'reject-pipe-mail') assert.match(c.diagnostic, /bool/i);
        if (c.name === 'reject-timer-type') assert.match(c.diagnostic, /bool|scalar mail/i);
        if (c.name === 'reject-timer-name') assert.match(c.diagnostic, /string|text/i);
        if (c.name === 'reject-timeout-type') assert.match(c.diagnostic, /bool/i);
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

test('five local compiler receipts agree on all thirty-three actor guests', () => verify(reports));
test('missing runs, dirty builds, stale inputs and false positives fail validation', () => {
  for (const mutate of [
    r => r.pop(), r => r[2].compiler.dirty = true, r => r[3].cases.pop(),
    r => r[0].cases[0].junit = r[0].cases[1].junit,
    r => r[1].cases[0].exits.pop(), r => r[4].cases[1].output = '0',
    r => r[2].cases[2].sha256 = '0'.repeat(64), r => r[3].cases.at(-1).diagnostic = 'timeout'
  ]) {
    const copy = structuredClone(reports);
    mutate(copy);
    assert.throws(() => verify(copy), assert.AssertionError);
  }
});
