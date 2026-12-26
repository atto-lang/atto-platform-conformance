// Replay the actual solver and independently detect single-formula mutations.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const model=readFileSync(new URL('./static-import-hidden-edge-authority-v1.smt2',import.meta.url),'utf8');
const want=[...Array(8).fill('unsat'),...Array(3).fill('sat')];
function run(source) {
  const p=spawnSync(process.env.Z3||'z3',['-in','-smt2'],{input:source,encoding:'utf8',timeout:30000,maxBuffer:1<<20});
  assert.ifError(p.error);assert.equal(p.signal,null);assert.equal(p.status,0,p.stderr);
  assert.equal(p.stderr,'');const out=p.stdout.trim().split(/\r?\n/);
  assert.equal(out.length,want.length);assert.ok(out.every(x=>x==='sat'||x==='unsat'));return out;
}
assert.deepEqual(run(model),want);
const mutants=[
 ['raw_hidden','(and hiddenEdge (not sourceAuthored) validSelection exactSelection)','(and hiddenEdge validSelection exactSelection)',0],
 ['member_blind','(and (= provider selectedProvider) (= member selectedMember) (= kind selectedKind))','(and (= provider selectedProvider) (= kind selectedKind))',1],
 ['provider_leaf','(and (= provider selectedProvider) (= member selectedMember) (= kind selectedKind))','(and (or sameLeaf (= provider selectedProvider)) (= member selectedMember) (= kind selectedKind))',2],
 ['kind_blind','(and (= provider selectedProvider) (= member selectedMember) (= kind selectedKind))','(and (= provider selectedProvider) (= member selectedMember))',3],
 ['unchecked_selection','(and hiddenEdge (not sourceAuthored) validSelection exactSelection)','(and hiddenEdge (not sourceAuthored) exactSelection)',4],
 ['private_namespace','(and (not hiddenEdge) explicitNamespace (= provider selectedProvider) publicMember)','(and (not hiddenEdge) explicitNamespace (= provider selectedProvider))',5],
 ['ambient_namespace','(and (not hiddenEdge) explicitNamespace (= provider selectedProvider) publicMember)','(and (not hiddenEdge) (= provider selectedProvider) publicMember)',6],
];
for(const [name,old,replacement,query] of mutants) {
  assert.equal(model.split(old).length,2,name+' anchor');
  assert.equal(run(model.replace(old,replacement))[query],'sat',name+' must expose a counterexample');
  console.log('IMPORT_EDGE_MUTATION_DETECTED',name,'query='+String(query+1));
}
console.log('IMPORT_EDGE_AUTHORITY_PASS baseline=11 mutants=7 queries=88 ABSTRACT_ONLY');
