// Run against a separately pinned atto-source.js checkout with Node 24.
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import policy from './v1.json' with {type:'json'};

assert.equal(process.argv.length,3,'supply the JavaScript compiler checkout');
const file=path=>pathToFileURL(resolve(process.argv[2],path));
const {spawnSupervisedNodeActor}=await import(file('src/actor-host.node.mjs'));
const spawn=()=>spawnSupervisedNodeActor({moduleUrl:file('tests/fixtures/worker-handler.mjs'),maxPending:1});
const message={type:'add',x:40n,y:2n};
const a=spawn(), b=spawn();
let checked=0;
try {
  assert.equal(a.actor.tryTell(message).code,'INITIALIZING');
  await Promise.all([a.actor.ready,b.actor.ready]);
  for (const [health,rule] of Object.entries(policy.running)) {
    assert.equal(a.control.setHealth(health),true);
    for (const restricted of [false,true]) {
      const send=restricted?a.control.tryRestrictedRequest:a.actor.tryRequest;
      const result=send(message);
      const expected=rule==='allow'||(restricted && rule==='restricted');
      assert.equal(result.accepted,expected,health);
      if (expected) assert.equal(await result.completion,42n);
      else {
        assert.equal(result.code,'UNHEALTHY');
        assert.ok(!('completion' in result));
      }
      assert.equal(a.actor.pendingBytes,0);
      assert.equal(a.actor.pending,0);
      ++checked;
    }
  }
  assert.equal(checked,8);
  assert.ok(a.control.setHealth('Healthy'));
  const outstanding=a.actor.request({type:'sleep',ms:500,n:1n});
  assert.equal(a.actor.tryRequest(message).code,'MAILBOX_FULL');
  assert.ok(a.control.panic());
  await assert.rejects(outstanding,/actor panic/);
  assert.equal(a.actor.pendingBytes,0);
  assert.equal(a.actor.tryTell(message).code,'UNHEALTHY');
  assert.equal(a.control.setHealth('Healthy'),false);
  await a.control.close();
  assert.equal(a.actor.tryTell(message).code,'TERMINATED');
  assert.equal(await b.actor.request(message),42n);
  console.log('Worker admission passed: 8 policy decisions, panic, retirement and peer progress');
} finally {
  await Promise.all([a.control.close(),b.control.close()]);
}
