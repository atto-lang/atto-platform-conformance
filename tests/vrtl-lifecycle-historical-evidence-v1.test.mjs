import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const data = JSON.parse(readFileSync(new URL('../evidence/vrtl-lifecycle-historical-v1.json', import.meta.url), 'utf8'));
const sha = /^[0-9a-f]{40}$/;
const profiles = {rs:'wasm_guest',llvm:'native_aot_o0_o2',forge:'native_aot',java:'jvm_guest',js:'generated_esm',cranelift:'linked_native_aot'};
const expectedIds = {rs:1448702852,llvm:1448700962,forge:1448701874,java:1448697198,js:1448703338,cranelift:1448702554};
const all = ['atto','cranelift','forge','hdl','java','js','llvm','net','realtime','rs','wasm'];
const positive = n => Number.isSafeInteger(n) && n > 0;
function check(d) {
  assert.equal(d.schema,'atto.vrtl-lifecycle-historical-observations.v1');
  assert.equal(d.scope,'restricted_scalar_lifecycle');
  assert.equal(d.qualification,'NOT_CERTIFIED');
  assert.equal(d.current_head_status,'NOT_ASSESSED');
  assert.equal(d.fixture_blob,'b2e900250142f1d2b0a05d503427c1da5e1d5aec');
  assert.deepEqual(d.observations.map(o=>o.backend).sort(),Object.keys(profiles).sort());
  assert.deepEqual([...d.observations.map(o=>o.backend),...d.unobserved_source_roles].sort(),all);
  assert.deepEqual(d.unqualified.slice().sort(),['current_head','merge_tree','whole_runtime','actor_isolation','zero_gc','java_native_aot','physical_device','full_backend_parity'].sort());
  const jobs = new Set();
  for(const o of d.observations) {
    assert.equal(o.repository,'atto-lang/atto-source.'+o.backend);
    assert.equal(o.repository_id,expectedIds[o.backend]);
    assert.equal(o.execution_profile,profiles[o.backend]);
    assert.equal(o.fixture_blob,d.fixture_blob);
    assert.match(o.source_commit,sha); assert.match(o.source_tree,sha);
    assert.equal(o.result,'HISTORICAL_TARGETED_PASS');
    assert.ok([o.run_id,o.job_id,o.runner_id,o.attempt,o.executed_steps,o.pr].every(positive));
    assert.ok(o.executed_steps >= 3);
    assert.ok(!jobs.has(o.job_id)); jobs.add(o.job_id);
    assert.ok(o.execution_step.length>0 && o.observed_marker.length>0);
    assert.match(o.fixture_path,/^(tests|fixtures)\/vrtl-lifecycle\/lifecycle\.atto$/);
  }
}
test('six historical observations, eleven source roles, no qualification',()=>check(data));
for(const [name, mutate] of [
  ['missing runner',d=>d.observations[0].runner_id=0],
  ['zero steps',d=>d.observations[0].executed_steps=0],
  ['different source blob',d=>d.observations[0].fixture_blob='0'.repeat(40)],
  ['duplicate backend',d=>d.observations[0]=d.observations[1]],
  ['runtime profile inflation',d=>d.observations.find(o=>o.backend==='java').execution_profile='native_aot'],
  ['current head inflation',d=>d.current_head_status='PASS'],
  ['qualification inflation',d=>d.qualification='CERTIFIED'],
  ['missing unobserved role',d=>d.unobserved_source_roles.pop()],
  ['missing zero-GC boundary',d=>d.unqualified=d.unqualified.filter(x=>x!=='zero_gc')],
  ['identity substitution',d=>d.observations[0].repository_id=1],
  ['symbolic commit',d=>d.observations[0].source_commit='main'],
  ['duplicated job',d=>d.observations[0].job_id=d.observations[1].job_id]
]) test('reject '+name,()=>{const d=structuredClone(data);mutate(d);assert.throws(()=>check(d));});
test('reject Cranelift JIT substitution for linked AOT',()=>{const d=structuredClone(data);d.observations.find(o=>o.backend==='cranelift').execution_profile='jit';assert.throws(()=>check(d));});
test('reject generated JS as native AOT',()=>{const d=structuredClone(data);d.observations.find(o=>o.backend==='js').execution_profile='native_aot';assert.throws(()=>check(d));});
