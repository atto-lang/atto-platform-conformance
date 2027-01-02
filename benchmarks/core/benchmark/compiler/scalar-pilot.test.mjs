import test from 'node:test';
import assert from 'node:assert/strict';
import { cases, run_pilot } from './scalar-pilot.mjs';
test('fixed corpus uses lossless process exit range and unique sources', () => {
  assert.equal(cases.length,6);
  assert.equal(new Set(cases.map(c=>c.id)).size,cases.length);
  assert.ok(cases.every(c=>Number.isInteger(c.expected)&&c.expected>=0&&c.expected<=127));
  assert.deepEqual(cases.map(c=>c.expected),[7,9,3,12,0,127]);
});
test('unknown mode and relative compiler rejected',()=>{
  assert.throws(()=>run_pilot('unknown','/bin/true'));
  assert.throws(()=>run_pilot('java','true'));
});
test('zero exit cannot stand in for compilation or guest result',()=>{
  assert.throws(()=>run_pilot('java','/bin/true'));
  assert.throws(()=>run_pilot('rust-wasm','/bin/true'));
  assert.throws(()=>run_pilot('llvm-native','/bin/true'));
});
test('missing or failing process cannot pass',()=>{
  assert.throws(()=>run_pilot('java','/nonexistent/atto-pilot-compiler'));
  assert.throws(()=>run_pilot('java','/bin/false'));
});

test('seeded workload preserves complete exit-safe expectations', async () => {
  const {generate_corpus} = await import('./scalar-corpus.mjs');
  for (const count of [100,1000,10000]) {
    const rows=generate_corpus(count,42,{exit_safe:true});
    assert.equal(rows.length,count);
    assert.equal(new Set(rows.map(x=>x.path)).size,count);
    assert.deepEqual(rows,generate_corpus(count,42,{exit_safe:true}));
    for (const row of rows) {
      const match=/return \((\d+) \+ (\d+)\) \* (\d+);/.exec(row.source);
      assert.ok(match);
      assert.equal(row.expected,(Number(match[1])+Number(match[2]))*Number(match[3]));
      assert.ok(row.expected>=0 && row.expected<=120);
    }
  }
});
test('generated runner fails closed for invalid sizes, seeds and budgets',()=>{
  for (const options of [{count:0},{count:10001},{count:1,seed:0},{count:1,budget_ms:0},{count:1,budget_ms:3600001}])
    assert.throws(()=>run_pilot('java','/bin/true',options));
  assert.throws(()=>run_pilot('java','/bin/true',{count:100,seed:42}));
  assert.throws(()=>run_pilot('java','/bin/true',{count:100,seed:42,budget_ms:1}));
});
