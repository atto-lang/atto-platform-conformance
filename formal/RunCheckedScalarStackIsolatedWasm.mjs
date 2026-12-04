// Execute the shared scalar probe semantics in real compiler-generated guests.
// Status 70 in the reference maps to backend-native overflow traps. This
// program checks full-width results in the guest; no output-pointer ABI claim.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
const [compilerArg,vectorPath,hostArg]=process.argv.slice(2);
const compiler=resolve(compilerArg), host=resolve(hostArg), vectors=JSON.parse(readFileSync(vectorPath,"utf8"));
assert.equal(vectors.schema,"checked-scalar-stack-probes-v1");
assert.equal(vectors.cases.length,182);
assert.equal(vectors.cases.filter(c=>c.status===70).length,54);
const literal=x=>{assert(/^-?\d+$/.test(x));return x===" -9223372036854775808".trim()?"(-9223372036854775807 - 1)":x;};
const chain="fnc probe(int a): int { let value: int = a;\n"+
 "value = value + 1;\n".repeat(255)+"return value; }\n";
const branch="fnc probe(int a, int b): int { let s: int = a + b; if a eq b then return b - a; fi return s - b; }\n";
function source(c){
 const call="probe("+c.inputs.map(literal).join(", ")+")";
 const body=c.status===0?"if "+call+" eq "+literal(c.out)+" then return 42; fi return 1;":"let result: int = "+call+"; if result eq 0 then return 42; fi return 1;";
 return (c.probe==="chain"?chain:branch)+"pub fnc main(): int { "+body+" }\n";
}
const {compileOresToWasm}=await import(pathToFileURL(join(host,"scripts/compile-ores.mjs")));
const {runIsolatedCoreGuest}=await import(pathToFileURL(join(host,"src/isolated-runner.mjs")));
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const compilerSha256=sha(readFileSync(compiler));
const d=mkdtempSync(join(tmpdir(),"atto-host-scalar-"));
let pass=0,traps=0,compileFail=0,executeFail=0;
const results=[];
try {
 for(const [i,c] of vectors.cases.entries()){
  const input=join(d,i+".atto"),output=join(d,i+".wasm");
  const src=source(c);writeFileSync(input,src,{flag:"wx"});
  let bytes,digest;
  try {
   const receipt=await compileOresToWasm({compiler,compilerSha256,source:input,output,operatorProfile:"canonical-i64-v5"});
   bytes=readFileSync(output);digest=sha(bytes);
   assert.equal(receipt.compilerSha256,compilerSha256);
   assert.equal(receipt.sourceSha256,sha(Buffer.from(src)));
   assert.equal(receipt.wasmSha256,digest);
  }catch(e){compileFail++;results.push({i,stage:"compile-bridge",detail:String(e).slice(0,350)});continue;}
  let value,fault;
  try {const r=await runIsolatedCoreGuest(bytes,{expectedSha256:digest,maxMemoryPages:2,timeoutMs:5000});value=r.value;assert.equal(r.admission.sha256,digest);assert.equal(r.admission.imports,0);assert.equal(r.admission.hostCapabilities,0);}
  catch(e){fault=e;}
  const ok=c.status===70?fault instanceof Error&&/^guest rejected or failed: wasm runtime trap: /.test(fault.message):!fault&&value===42n;
  if(ok){pass++;traps+=Number(c.status===70);}
  else{executeFail++;results.push({i,stage:"host-execute",expected:c.status,value:String(value),fault:String(fault||"").slice(0,350)});}
 }
 assert.equal(sha(readFileSync(compiler)),compilerSha256);
 console.log(JSON.stringify({lane:"llvm-wasm-isolated-host",pass,traps,compileFail,executeFail,results}));
 assert.equal(compileFail,0);assert.equal(executeFail,0);assert.equal(pass,182);assert.equal(traps,54);
 console.log("WASM_ISOLATED_HOST_PASS cases=182 traps=54");
}finally{rmSync(d,{recursive:true,force:true});}
