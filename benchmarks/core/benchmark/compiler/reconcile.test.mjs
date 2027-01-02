import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcile } from './reconcile.mjs';
const manifest = {workload:'fixed',seed:null,cases:[{id:'one',source_digest:'a'.repeat(64),expected:7},{id:'two',source_digest:'b'.repeat(64),expected:0}]};
const reports = () => ['java','rust-wasm','llvm-native'].map(mode=>({mode,scope:'local_scalar_pilot',authenticated:false,performance_comparable:false,workload:'fixed',seed:null,case_count:2,results:manifest.cases.map(c=>({...c,actual:c.expected,artifact_digest:mode==='java'?null:'c'.repeat(64),compile_elapsed_ns:mode==='java'?null:100,guest_elapsed_ns:50}))}));
test('complete local observations agree without certifying parity',()=>assert.deepEqual(reconcile(manifest,reports()),{observation_agreement:true,case_count:2,observations:6,authenticated:false,compiler_parity:'not_verified',performance_comparable:false}));
const mutations = {
  'missing backend':r=>r.pop(), 'duplicate backend':r=>r[1].mode='java', 'unknown backend':r=>r[1].mode='unknown',
  'missing case':r=>r[0].results.pop(), 'duplicate case':r=>r[0].results[1]=r[0].results[0], 'reordered cases':r=>r[0].results.reverse(),
  'wrong digest':r=>r[1].results[0].source_digest='d'.repeat(64), 'wrong observed result':r=>r[2].results[0].actual=8,
  'wrong declared expectation':r=>r[2].results[0].expected=8, 'missing artifact':r=>r[1].results[0].artifact_digest=null,
  'fabricated Java artifact':r=>r[0].results[0].artifact_digest='d'.repeat(64), 'missing timing':r=>r[2].results[0].guest_elapsed_ns=0,
  'different seed':r=>r[0].seed=42, 'different workload':r=>r[0].workload='generated', 'incorrect count':r=>r[0].case_count=1,
  'promoted authentication':r=>r[0].authenticated=true, 'promoted performance':r=>r[0].performance_comparable=true, 'wrong scope':r=>r[0].scope='verified',
};
for (const [name, mutate] of Object.entries(mutations)) test('reject '+name,()=>{const r=reports();mutate(r);assert.throws(()=>reconcile(manifest,r));});
test('reject duplicate canonical IDs',()=>assert.throws(()=>reconcile({...manifest,cases:[manifest.cases[0],manifest.cases[0]]},reports())));
test('reject exit truncation',()=>assert.throws(()=>reconcile({...manifest,cases:[{...manifest.cases[0],expected:263}]},reports())));
