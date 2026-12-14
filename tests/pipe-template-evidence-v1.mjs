import {readFileSync} from 'node:fs';
function validateEvidence(x) {
 const hash=s=>typeof s==="string"&&/^[a-f0-9]{40}$/.test(s);
 const fail=msg=>{throw Error(msg)};
 if(x.status!=="NOT_EXECUTED"||Object.values(x.profiles).some(v=>v!=="NOT_EXECUTED")||x.cases.some(c=>c.status!=="NOT_EXECUTED"))fail("unqualified parity promotion");
 if(new Set(x.cases.map(c=>c.id)).size!==x.cases.length)fail("duplicate case ID");
 const roster={js_static_string_locals:["js","PASSED_SCOPE_ONLY"],java_lexer_ast:["java","PASSED_LEXER_ONLY"],rs_lexer:["rs","PASSED_LEXER_ONLY"],forge_compiler_negative:["forge","PASSED_LEXER_ONLY"],rs_static_guest:["rs","PASSED_SCOPE_ONLY"],java_checked_pipe_jdbc:["java","PASSED_HOST_ONLY"]};
 if(Object.keys(x.restricted_stage_receipts).sort().join()!==Object.keys(roster).sort().join())fail("receipt roster");
 for(const [id,r] of Object.entries(x.restricted_stage_receipts)){
  if(r.backend!==roster[id][0]||r.status!==roster[id][1]||!hash(r.head)||!hash(r.tree)||!/^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/[1-9][0-9]*$/.test(r.run)||!Number.isSafeInteger(r.job_id)||r.job_id<=0||!Number.isSafeInteger(r.tests)||r.tests<=0||r.failures!==0||typeof r.scope!=="string"||!r.scope.trim())fail("invalid scoped receipt: "+id);
 }
 const guest=x.restricted_stage_receipts.rs_static_guest;
 if(guest.positive!==7||guest.negative!==7||guest.tests!==guest.positive+guest.negative)fail("incomplete Rust guest case roster");
 const p=x.production_sql_binding_fold;
 if(!p||p.backend!=="java"||p.status!=="PASSED_BOUNDED_HOST_REFINEMENT"||!hash(p.head)||!hash(p.tree)||!hash(p.binder_blob)||!hash(p.witness_blob)||!/^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/[1-9][0-9]*$/.test(p.run)||!Number.isSafeInteger(p.job_id)||p.job_id<=0||p.checked!==234050||p.accepted!==2033||p.rejected!==232017||p.accepted+p.rejected!==p.checked||p.repeated!==1948||p.zero!==1||p.nullable!==792||typeof p.scope!=="string"||!p.scope.trim())fail("invalid production refinement receipt");
 const f=x.formal_sql_binding_fold;
 if(f.status!=="PASSED_BOUNDED_ABSTRACT_ONLY"||!hash(f.blob)||!hash(f.verified_head)||f.checked!==234050||f.accepted<=0||f.rejected<=0||f.accepted+f.rejected!==f.checked||f.mutantsKilled!==8)fail("invalid abstract model receipt");
}
function testEvidence(j){
 validateEvidence(j);
 const mutants=[
  x=>x.status="PASS",x=>x.profiles.java="PASS",x=>x.cases[0].status="PASS",x=>x.cases.push(x.cases[0]),
  x=>delete x.restricted_stage_receipts.rs_lexer,x=>x.restricted_stage_receipts.forge_compiler_negative.status="PASSED_SCOPE_ONLY",
  x=>x.restricted_stage_receipts.rs_lexer.head="main",x=>x.restricted_stage_receipts.java_lexer_ast.tree="",
  x=>x.restricted_stage_receipts.js_static_string_locals.failures=1,x=>x.restricted_stage_receipts.rs_lexer.tests=0,
  x=>x.restricted_stage_receipts.rs_lexer.job_id=0,x=>x.formal_sql_binding_fold.accepted=0,x=>x.formal_sql_binding_fold.mutantsKilled=7,
  x=>x.restricted_stage_receipts.java_checked_pipe_jdbc.status="PASSED_SCOPE_ONLY",x=>x.restricted_stage_receipts.rs_static_guest.negative=0,
  x=>x.production_sql_binding_fold.status="PASSED_SCOPE_ONLY",x=>x.production_sql_binding_fold.binder_blob="main",x=>x.production_sql_binding_fold.repeated=0,
  x=>x.production_sql_binding_fold.checked=234049,x=>x.production_sql_binding_fold.witness_blob="",x=>delete x.production_sql_binding_fold
 ];for(const mutate of mutants){let copy=JSON.parse(JSON.stringify(j));mutate(copy);let killed=false;try{validateEvidence(copy)}catch{ killed=true }if(!killed)throw Error("surviving evidence mutant")}
 return {cases:j.cases.length,profiles:Object.keys(j.profiles).length,scopedReceipts:Object.keys(j.restricted_stage_receipts).length,mutantsRejected:mutants.length};
}
const registry=JSON.parse(readFileSync(new URL('../contracts/pipe-template-strings-v1.json',import.meta.url),'utf8'));
console.log(JSON.stringify(testEvidence(registry)));
