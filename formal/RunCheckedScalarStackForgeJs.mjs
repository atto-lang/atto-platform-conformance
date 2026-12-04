// Execute the shared scalar probe semantics in real compiler-generated guests.
// Status 70 in the reference maps to backend-native overflow traps. This
// program checks full-width results in the guest; no output-pointer ABI claim.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const [lane,compilerArg,vectorPath]=process.argv.slice(2);
assert(["forge","js"].includes(lane));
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
const d=mkdtempSync(join(tmpdir(),"atto-scalar-extra-"));
let pass=0,traps=0,compileFail=0,executeFail=0;
const results=[];
const {compileAttoScalarV1:compile} = lane==="js"?await import(pathToFileURL(compiler)):{};
try {
 const driver=join(d,"driver.cpp");
 writeFileSync(driver,'#include <cstdint>\n#include <iostream>\nextern "C" std::int64_t oresforge_entry();\nint main(){std::cout << oresforge_entry() << "\\n";}\n');
 for(const [i,c] of vectors.cases.entries()){
   const input=join(d,i+".atto");
   writeFileSync(input,source(c));
   if(lane==="js"){
     let code;
     try{code=compile(source(c));}catch(e){compileFail++;results.push({i,stage:"compile",detail:String(e).slice(0,300)});continue;}
     try {
       const {main}=await import("data:text/javascript;charset=utf-8,"+encodeURIComponent(code));
       assert.equal(typeof main,"function");
       let result,fault;try{result=main();}catch(e){fault=e;}
       const ok=c.status===70?fault instanceof RangeError&&fault.name==="ArithmeticOverflowError"&&fault.code==="integer_overflow"&&fault.abiCode===65537:!fault&&result===42n;
       if(ok){pass++;traps+=Number(c.status===70);}else{executeFail++;results.push({i,stage:"execute",expected:c.status,result:String(result),fault:String(fault||"")});}
     }catch(e){executeFail++;results.push({i,stage:"load",detail:String(e).slice(0,300)});}
   }else{
     const comp=spawnSync(compiler,["emit-call-asm","x86_64",input],{encoding:"utf8",timeout:20000});
     if(comp.status!==0||comp.error||comp.signal||!comp.stdout.trim()){compileFail++;results.push({i,stage:"compile",detail:String(comp.stderr||comp.error||"").slice(0,300)});continue;}
     const asm=join(d,i+".s");writeFileSync(asm,comp.stdout);
     for(const opt of ["0","2"]){
       const exe=join(d,i+"-"+opt+".elf");
       const link=spawnSync("g++",["-O"+opt,"-x","assembler",asm,"-x","c++",driver,"-o",exe],{encoding:"utf8",timeout:20000});
       if(link.status!==0||link.error||link.signal){compileFail++;results.push({i,opt,stage:"link",detail:String(link.stderr||link.error||"").slice(0,300)});continue;}
       const run=spawnSync(exe,[],{encoding:"utf8",timeout:5000});
       const ok=!run.error&&(c.status===70?run.signal==="SIGILL"&&run.stdout==="":run.status===0&&run.signal===null&&run.stdout==="42\n");
       if(ok){pass++;traps+=Number(c.status===70);}else{executeFail++;results.push({i,opt,stage:"execute",expected:c.status,status:run.status,signal:run.signal,stdout:run.stdout,stderr:run.stderr?.slice(0,300)});}
     }
   }
 }
 console.log(JSON.stringify({lane,pass,traps,compileFail,executeFail,results}));
 assert.equal(compileFail,0);assert.equal(executeFail,0);
 assert.equal(pass,lane==="forge"?364:182);assert.equal(traps,lane==="forge"?108:54);
 console.log("SHARED_SCALAR_GUEST_PASS "+lane+" cases="+pass+" traps="+traps);
}finally{rmSync(d,{recursive:true,force:true});}
