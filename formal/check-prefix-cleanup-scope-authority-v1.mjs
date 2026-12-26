import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const model=readFileSync(new URL('./prefix-cleanup-scope-authority-v1.smt2',import.meta.url),'utf8');
const want=[...Array(9).fill('unsat'), 'sat','sat'];
function run(source) {
  const p=spawnSync(process.env.Z3||'z3',['-in','-smt2'],{input:source,encoding:'utf8',timeout:30000,maxBuffer:1<<20});
  assert.ifError(p.error);assert.equal(p.signal,null);assert.equal(p.status,0,p.stderr);assert.equal(p.stderr,'');
  const out=p.stdout.trim().split(/\r?\n/);
  assert.equal(out.length,want.length);assert.ok(out.every(x=>x==='sat'||x==='unsat'));return out;
}
assert.deepEqual(run(model),want);
const guard='(and (= form 0) (= owner target) checked captured open (< depth cap))';
const mutants=[
 ['stage_authority','(= form 0) ',0],
 ['foreign_scope','(= owner target) ',1],
 ['unchecked_handler','checked ',2],
 ['partial_capture','captured ',3],
 ['closed_scope','open ',4],
 ['capacity',' (< depth cap)',5],
];
assert.equal(model.split(guard).length,2);
for(const [name,remove,query] of mutants) {
  assert.ok(guard.includes(remove));
  assert.equal(run(model.replace(guard,guard.replace(remove,'')))[query],'sat',name);
  console.log('PREFIX_CLEANUP_MUTANT_DETECTED',name);
}
console.log('PREFIX_CLEANUP_SCOPE_PASS baseline=11 mutants=6 queries=77 ABSTRACT_ONLY');
