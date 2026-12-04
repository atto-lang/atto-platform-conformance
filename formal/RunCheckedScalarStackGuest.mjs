// Execute the shared scalar probe semantics in real compiler-generated guests.
// Status 70 in the reference maps to backend-native overflow traps. This
// program checks full-width results in the guest; no output-pointer ABI claim.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
const [lane,compilerArg,vectorPath]=process.argv.slice(2);
assert(["llvm","rust-wasm"].includes(lane));
const compiler=resolve(compilerArg), vectors=JSON.parse(readFileSync(vectorPath,"utf8"));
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
const d=mkdtempSync(join(tmpdir(),"atto-scalar-"));
let pass=0, compileFail=0, executeFail=0, traps=0;
const results=[];
try {
 for(const [i,c] of vectors.cases.entries()){
  const input=join(d,i+".atto"),output=join(d,i+(lane==="llvm"?".ll":".wasm"));
  writeFileSync(input,source(c));
  const args=[input,"-o",output,...(lane==="llvm"?["--emit-llvm"]:[])];
  const comp=spawnSync(compiler,args,{encoding:"utf8",timeout:20000});
  if(comp.status!==0||comp.error||comp.signal){
   compileFail++;results.push({i,probe:c.probe,expected:c.status,stage:"compile",status:comp.status,signal:comp.signal,detail:String(comp.stderr||comp.error||"").slice(0,300)});continue;
  }
  if(lane==="llvm"){
   for(const opt of ["0","2"]){
    const exe=join(d,i+"-"+opt+".elf");
    const link=spawnSync("clang",["-x","ir","-O"+opt,output,"-o",exe],{encoding:"utf8",timeout:20000});
    if(link.status!==0||link.error||link.signal){compileFail++;results.push({i,opt,stage:"link",detail:String(link.stderr||link.error||"").slice(0,300)});continue;}
    const run=spawnSync(exe,[],{encoding:"utf8",timeout:5000});
    const ok=!run.error&&(c.status===70?run.signal==="SIGILL":run.status===42&&run.signal===null);
    if(ok){pass++;traps+=Number(c.status===70);}else{executeFail++;results.push({i,opt,stage:"execute",expected:c.status,status:run.status,signal:run.signal,error:String(run.error||"")});}
   }
  }else{
   try {
    const {instance}=await WebAssembly.instantiate(readFileSync(output),{});
    const main=instance.exports.main,panic=instance.exports.panic_code;
    assert.equal(typeof main,"function");
    assert(panic instanceof WebAssembly.Global);
    let result, fault;
    try{result=main();}catch(e){fault=e;}
    const ok=c.status===70?fault instanceof WebAssembly.RuntimeError&&panic.value===1:!fault&&result===42n&&panic.value===0;
    if(ok){pass++;traps+=Number(c.status===70);}else{executeFail++;results.push({i,stage:"execute",expected:c.status,result:String(result),panic:panic.value,fault:String(fault||"")});}
   }catch(e){executeFail++;results.push({i,stage:"instantiate",detail:String(e).slice(0,300)});}
  }
 }
 console.log(JSON.stringify({lane,pass,traps,compileFail,executeFail,results}));
 assert.equal(compileFail,0);assert.equal(executeFail,0);
 assert.equal(pass,lane==="llvm"?364:182);assert.equal(traps,lane==="llvm"?108:54);
 console.log("SHARED_SCALAR_GUEST_PASS "+lane+" cases="+pass+" traps="+traps);
}finally{rmSync(d,{recursive:true,force:true});}
