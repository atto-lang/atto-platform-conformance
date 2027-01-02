import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assessNioActorEvidence, nioActorBackends, nioActorRequiredVectors} from '../tools/verify-nio-actor-parity-v1.mjs';

const manifest = JSON.parse(readFileSync(new URL('../contracts/v1/nio-actor-parity-v1.json', import.meta.url), 'utf8'));
const head = 'a'.repeat(40), tree = 'b'.repeat(40);
const compiler_sha = 'c'.repeat(40), runtime_sha = 'e'.repeat(40), fixture_sha = 'f'.repeat(40);
const sha256 = 'sha256:'+'d'.repeat(64);
const emptyFile = 'sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const optimized = {
  optimization_trace_sha256:'sha256:'+'1'.repeat(64),
  optimized_actor_target:'Counter.receive'
};
const modes = {
  'java/jvm':['jvm','direct-bytecode'], 'java/native-image':['native-image','direct-aot'],
  'graal/truffle':['jvm','truffle-interpreted'], 'graal/jit':['jvm','truffle-optimized'],
  'graal/hybrid':['native-image','truffle-optimized']
};
const pin = (backend='java/jvm') => ({backend,repository:manifest.repositories[backend],head_sha:head,
  tree_sha:tree,compiler_sha,runtime_sha,fixture_sha,required_vectors:[...nioActorRequiredVectors],
  ...(modes[backend]?.[1]==='truffle-optimized' ? optimized : {})});
const good = (backend='java/jvm') => ({
  backend,repository:manifest.repositories[backend],head_sha:head,tree_sha:tree,
  site:'source-org',scope:'private-source-compiler-runtime',host:'node',raw_tcp:'unsupported',
  run:{id:123,attempt:1,head_sha:head,repository:manifest.repositories[backend],status:'completed',conclusion:'success'},
  jobs:[{id:456,run_id:123,attempt:1,status:'completed',conclusion:'success',runner_id:42,runner_name:'runner-42',steps:[
    {number:1,name:'Compile Oreslang guest source',status:'completed',conclusion:'success'},
    {number:2,name:'Execute compiled Oreslang guest',status:'completed',conclusion:'success'}
  ]}],
  review:{reviewer:'ORESoftware',author:'the1mills',head_sha:head,state:'APPROVED',review_id:778},
  security_review:{reviewer:'independent-security-auditor',head_sha:head,state:'APPROVED',review_id:779},
  compiler:{commit:compiler_sha},artifact:{sha256,source_sha:head,profile:backend,fixture_sha},
  execution:{profile:backend,runtime_sha,artifact_sha256:sha256,job_id:456,
    host:modes[backend]?.[0] ?? backend.split('/')[1],guest:modes[backend]?.[1],
    ...(modes[backend]?.[1]==='truffle-optimized' ? {...optimized,optimized_actor_entries:8} : {})},
  vectors:nioActorRequiredVectors.map(id => ({
    id,outcome:'pass',guest_executed:true,job_id:456,profile:backend,
    ...(id==='nio_nonblocking_syscalls' ? {trace_sha256:'sha256:'+'2'.repeat(64),blocking_data_calls:0} : {}),
    ...(id==='nio_stalled_peer_progress' ? {trace_sha256:'sha256:'+'3'.repeat(64),worker_budget:32,
      peak_workers:32,pending_reads:40,marker_ns:500,deadline_ns:1000,
      sibling_before_release:true,control_before_release:true} : {})
  }))
});
const classify = (e,p=pin(e.backend)) => assessNioActorEvidence(e,p).classification;

test('all compiler profiles have an explicit actor scope and current repository',()=>{
  assert.equal(manifest.schema,'oreslang.nio-actor-parity/1');
  assert.equal(manifest.status,'normative_target_not_execution_evidence');
  const matrix = readFileSync(new URL('../compiler-parity/README.md', import.meta.url),'utf8');
  const rows = [...matrix.matchAll(/^\| ([a-z-]+\/[a-z-]+) \|/gm)].map(m => m[1]);
  assert.deepEqual(Object.keys(manifest.excludedProfiles),['mini/native']);
  assert.deepEqual(manifest.backends,rows.filter(p => p !== 'mini/native'));
  assert.deepEqual(manifest.backends,nioActorBackends);
  for (const backend of manifest.backends)
    assert.equal(manifest.repositories[backend],'atto-lang/atto-source.'+backend.split('/')[0]);
  assert.deepEqual(Object.keys(manifest.repositories),manifest.backends);
});
test('legacy Java and cross-profile evidence never confer execution credit',()=>{
  assert.equal(classify(good('java')),'UNVERIFIED');
  for (const a of Object.keys(modes)) for (const b of Object.keys(modes)) {
    if (a===b) continue;
    const e=good(a);
    assert.equal(classify(e,pin(b)),'UNVERIFIED');
    const [host,guest]=modes[b];
    Object.assign(e.execution,{host,guest});
    assert.equal(classify(e),'UNVERIFIED');
  }
});
test('optimized profiles require guest compilation evidence',()=>{
  for (const b of ['graal/jit','graal/hybrid']) {
    const e=good(b);
    assert.equal(classify(e),'EXECUTION_REVIEW_REQUIRED');
    delete e.execution.optimization_trace_sha256;
    assert.equal(classify(e),'UNVERIFIED');
  }
});
test('an empty trace, scalar loop or installed but unused code cannot qualify an actor',()=>{
  for (const b of ['graal/jit','graal/hybrid']) {
    for (const update of [
      {optimization_trace_sha256:emptyFile}, {optimization_trace_sha256:'sha256:'+'4'.repeat(64)},
      {optimized_actor_target:'ScalarLoop.for'}, {optimized_actor_target:null},
      ...[0,-1,1.5,'1',undefined].map(optimized_actor_entries=>({optimized_actor_entries}))
    ]) {
      const e=good(b);
      Object.assign(e.execution,update);
      assert.equal(classify(e),'UNVERIFIED');
    }
    for (const update of [{optimization_trace_sha256:emptyFile},{optimized_actor_target:' '}]) {
      const e=good(b);
      Object.assign(e.execution,update);
      assert.equal(classify(e,{...pin(b),...update}),'UNVERIFIED');
    }
    for (const field of Object.keys(optimized)) {
      const p=pin(b);
      delete p[field];
      assert.equal(classify(good(b),p),'UNVERIFIED');
    }
  }
});
test('zero-byte syscall and progress traces cannot back a passing vector',()=>{
  for (const id of ['nio_nonblocking_syscalls','nio_stalled_peer_progress']) {
    const e=good();
    e.vectors.find(v=>v.id===id).trace_sha256=emptyFile;
    assert.equal(classify(e),'UNVERIFIED');
  }
});
test('a successful unrelated job cannot supply the execution vectors',()=>{
  const e=good();
  e.jobs.push({...e.jobs[0],id:987,steps:[{...e.jobs[0].steps[0],name:'Upload report'}]});
  e.vectors[0].job_id=987;
  assert.equal(classify(e),'UNVERIFIED');
});
test('a pass label cannot override missing traces, saturation, CONTROL or latency checks',()=>{
  for (const [id,values] of [
    ['nio_nonblocking_syscalls',{trace_sha256:null,blocking_data_calls:1}],
    ['nio_stalled_peer_progress',{trace_sha256:null,worker_budget:-1,peak_workers:33,pending_reads:32,
      marker_ns:1000,deadline_ns:0,sibling_before_release:false,control_before_release:false}]
  ]) {
    for (const [field,bad] of Object.entries(values)) {
      const e=good();
      e.vectors.find(v=>v.id===id)[field]=bad;
      assert.equal(classify(e),'UNVERIFIED',field);
    }
  }
});
test('mandatory source-free safety and runner clauses are present',()=>{
  assert.deepEqual(manifest.requiredVectors,nioActorRequiredVectors);
  for (const v of ['nio_cancel_before_ready','nio_descriptor_reuse_aba','nio_no_guest_on_reactor',
    'nio_nonblocking_syscalls','nio_stalled_peer_progress',
    'actor_same_actor_single_flight','actor_two_actor_physical_overlap','actor_control_progress_under_saturation'])
    assert.ok(manifest.requiredVectors.includes(v));
  assert.ok(Object.values(manifest.evidenceBoundary).every(x=>x===true));
});
for (const backend of nioActorBackends) {
  test(backend+': nominal guest receipts never self-certify',()=>{
    assert.equal(classify(good(backend),pin(backend)),'EXECUTION_REVIEW_REQUIRED');
  });
}
const mutations = [
  ['missing runtime record',e=>{delete e.execution},'UNVERIFIED'],
  ['wrong runtime',e=>{e.execution.runtime_sha=head},'UNVERIFIED'],
  ['wrong compiler',e=>{e.compiler.commit=head},'UNVERIFIED'],
  ['wrong fixture',e=>{e.artifact.fixture_sha=head},'UNVERIFIED'],
  ['different artifact ran',e=>{e.execution.artifact_sha256='sha256:'+'0'.repeat(64)},'UNVERIFIED'],
  ['wrong artifact profile',e=>{e.artifact.profile='rs/wasm'},'UNVERIFIED'],
  ['wrong execution profile',e=>{e.execution.profile='wasm/node'},'UNVERIFIED'],
  ['borrowed vector',e=>{e.vectors[0].profile='graal/jit'},'UNVERIFIED'],
  ['zero-step admission',e=>{e.jobs[0].steps=[]},'ADMISSION_FAILURE'],
  ['unassigned runner',e=>{e.jobs[0].runner_id=0},'ADMISSION_FAILURE'],
  ['queued steps only',e=>{e.jobs[0].steps.forEach(x => x.status='queued')},'ADMISSION_FAILURE'],
  ['housekeeping only',e=>{e.jobs[0].steps.forEach(x => x.name='Set up job')},'ADMISSION_FAILURE'],
  ['no runner name',e=>{e.jobs[0].runner_name=''},'ADMISSION_FAILURE'],
  ['source-free-only receipt',e=>{e.scope='source-free'},'SOURCE_FREE_ONLY'],
  ['unapproved alternative source destination',e=>{e.site='alternative-org'},'UNVERIFIED'],
  ['wrong head',e=>{e.head_sha='e'.repeat(40)},'UNVERIFIED'],
  ['wrong tree',e=>{e.tree_sha='e'.repeat(40)},'UNVERIFIED'],
  ['unbound workflow head',e=>{e.run.head_sha='e'.repeat(40)},'UNVERIFIED'],
  ['missing review',e=>{delete e.review},'UNVERIFIED'],
  ['self-approval',e=>{e.review.author='ORESoftware'},'UNVERIFIED'],
  ['stale approval',e=>{e.review.head_sha='e'.repeat(40)},'UNVERIFIED'],
  ['zero review ID',e=>{e.review.review_id=0},'UNVERIFIED'],
  ['missing independent security approval',e=>{delete e.security_review},'UNVERIFIED'],
  ['operator-controlled ORESoftware security approval',e=>{e.security_review.reviewer='ORESoftware'},'UNVERIFIED'],
  ['operator-controlled the1mills security approval',e=>{e.security_review.reviewer='the1mills'},'UNVERIFIED'],
  ['stale independent security approval',e=>{e.security_review.head_sha='e'.repeat(40)},'UNVERIFIED'],
  ['missing guest executable receipt',e=>{e.vectors.pop()},'UNVERIFIED'],
  ['progress without syscall evidence',e=>{e.vectors=e.vectors.filter(v=>v.id!=='nio_nonblocking_syscalls')},'UNVERIFIED'],
  ['blocking fallback despite progress',e=>{e.vectors.find(v=>v.id==='nio_nonblocking_syscalls').outcome='fail'},'EXECUTED_TEST_FAILURE'],
  ['stalled peer starves new work',e=>{e.vectors.find(v=>v.id==='nio_stalled_peer_progress').outcome='fail'},'EXECUTED_TEST_FAILURE'],
  ['unexecuted guest vector',e=>{e.vectors[0].guest_executed=false},'UNVERIFIED'],
  ['duplicate vector',e=>{e.vectors[1].id=e.vectors[0].id},'UNVERIFIED'],
  ['foreign job',e=>{e.vectors[1].job_id=999},'UNVERIFIED'],
  ['missing compile step',e=>{e.jobs[0].steps[0].name='shell placeholder'},'UNVERIFIED'],
  ['duplicate compile step',e=>{e.jobs[0].steps[1].name='Compile Oreslang guest source'},'UNVERIFIED'],
  ['duplicate step number',e=>{e.jobs[0].steps[1].number=1},'UNVERIFIED'],
  ['missing artifact digest',e=>{e.artifact.sha256=''},'UNVERIFIED'],
  ['failed executed guest',e=>{e.vectors[0].outcome='fail'},'EXECUTED_TEST_FAILURE'],
  ['unsupported needs reason',e=>{e.vectors[0].outcome='unsupported'},'UNVERIFIED'],
  ['unsupported with reason',e=>{e.vectors[0].outcome='unsupported';e.vectors[0].reason='no host TCP capability'},'PARTIAL_SUPPORT_REVIEW_REQUIRED'],
  ['browser WASM raw TCP unsupported',e=>{e.host='browser';e.raw_tcp='supported'},'UNVERIFIED']
];
for (const [name,mutate,want] of mutations) {
  test('fail-closed: '+name,()=>{
    const e=good('wasm/browser');mutate(e);
    assert.equal(classify(e,pin('wasm/browser')),want);
  });
}
test('trusted vector inventory cannot be reduced by supplied receipt',()=>{
  const p=pin();p.required_vectors.pop();
  assert.equal(classify(good(),p),'UNVERIFIED');
});
