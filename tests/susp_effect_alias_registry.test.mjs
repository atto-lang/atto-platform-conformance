import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve, sep} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const registry = JSON.parse(await readFile(new URL('../contracts/susp-effect-alias-v1.json',import.meta.url),'utf8'));
function validateSuspRegistry(r){
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);const require=(b,m)=>{if(!b)throw Error(m)};
 require(r.schema==="atto.susp-effect-alias.v1"&&r.version===1&&r.canonical==="susp","schema or canonical");
 require(equal(r.aliases,["susp","suspends","⧖","∂"]),"alias set");
 require(equal(r.forbidden_aliases,["#","▽"])&&r.effect_identity.includes("distinct")&&r.effect_identity.includes("zero or more explicit suspensions"),"forbidden or effect identity");
 require(r.status==="FOUR_ALIAS_CONTRACT_CANDIDATE_NOT_EXECUTED","status");
 const expectedBackends=["rs-browser","java","llvm","net","wasm-independent","forge","cranelift","js","hdl","atto","realtime"];
 require(equal(Object.keys(r.backend_status).sort(),expectedBackends.sort())&&Object.values(r.backend_status).every(s=>s==="NOT_EXECUTED"),"uncertified backend");
 const expectedIds=["await_short","await_long","class_and_type_parse","generator_effect_parse","generator_long_effect_parse","await_unmarked","pure_susp","duplicate_marker","direct_suspend_lambda","not_a_callable_type","await_hourglass","await_partial","unicode_class_and_type_parse","generator_hourglass_parse","generator_partial_parse","duplicate_symbol_markers","duplicate_mixed_marker","pure_hourglass","pure_partial","lookalike_triangle","unicode_trivia_and_word_boundary"];
 require(equal(r.required_cases.map(c=>c.id).sort(),expectedIds.sort()),"case inventory");
 for(const c of r.required_cases){
  require(["pass","fail"].includes(c.kind)&&["frontend_parse","parse","compile","guest_jspsi"].includes(c.stage),"invalid stage");
  require(c.path===`fixtures/susp/${c.kind}/${c.id}.atto`,"fixture path");
  if(c.id==="lookalike_triangle")require(c.kind==="fail"&&c.stage==="parse"&&c.expected_diagnostic?.positioned===true&&c.expected_diagnostic?.no_guest_artifact===true&&equal(c.expected_diagnostic?.categories,["lexical","syntax"]),"lookalike rejection oracle");
  else if(c.kind==="fail")require(/^E_[A-Z_]+$/.test(c.expected_error),"missing diagnostic");
  if(c.stage==="guest_jspsi")require(c.kind==="pass"&&c.expected_result===42&&c.expected_explicit_suspensions_min===0&&!Object.hasOwn(c,"expected_yields_min"),"suspension execution oracle");
 }
 require(r.focused_evidence.scope.includes("historical two-spelling subset only")&&r.focused_evidence.scope.includes("not been individually executed")&&r.focused_evidence.mirrored_source_test_blob_count>0&&r.evidence_rule.includes("Zero-step workflows are NOT_EXECUTED"),"historical evidence scope");
 return r.required_cases.length;
}
test('four canonical-equivalent spellings and exact unexecuted backend inventory',()=>assert.equal(validateSuspRegistry(registry),21));
test('negative controls reject missing aliases, fixtures, diagnostics and false promotion',()=>{
 const mutations=[r=>r.aliases.pop(),
r=>r.aliases[2]="▽",
r=>r.backend_status["rs-browser"]="FOCUSED_PASS",
r=>delete r.backend_status.llvm,
r=>r.required_cases.pop(),
r=>r.required_cases.find(c=>c.id==="lookalike_triangle").expected_diagnostic.positioned=false,
r=>r.required_cases.find(c=>c.id==="await_hourglass").expected_explicit_suspensions_min=1,
r=>r.required_cases.find(c=>c.id==="await_short").expected_yields_min=1,
r=>r.required_cases.find(c=>c.id==="pure_partial").expected_error=""];
 for(const m of mutations){const x=structuredClone(registry);m(x);assert.throws(()=>validateSuspRegistry(x));}
});
test('all 21 required fixtures exist, are nonempty, and stay within the repository',async()=>{
 for(const c of registry.required_cases){
  const full=resolve(root,c.path);assert.ok(full.startsWith(root+sep));
  const text=await readFile(full,'utf8');assert.ok(text.includes('fnc')&&text.trim().length>25,c.id);
 }
});
test('all four suspending generator fixture spellings change only the marker',async()=>{
 const pairs=[['generator_effect_parse','susp'],['generator_long_effect_parse','suspends'],['generator_hourglass_parse','⧖'],['generator_partial_parse','∂']];
 const sources=await Promise.all(pairs.map(async ([id,marker])=>{
  const text=(await readFile(resolve(root,'fixtures/susp/pass/'+id+'.atto'),'utf8')).split('\n').filter(line=>!line.trimStart().startsWith('//')).join('\n');
  assert.ok(text.includes('pub '+marker+' fnc *gen'),id);
  return text.replace('pub '+marker+' fnc *gen','pub susp fnc *gen').replace(/\{\s*yield 42;\s*\}/g,'{ yield 42; }');
 }));
 for(const source of sources)assert.equal(source,sources[0]);
});
