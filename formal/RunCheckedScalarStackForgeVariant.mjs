// Forge callable assembly semantic variant: immutable bindings and chunked chain.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
const [compilerArg,vectorPath]=process.argv.slice(2);
const compiler=resolve(compilerArg),v=JSON.parse(readFileSync(vectorPath,"utf8"));
assert.equal(v.schema,"checked-scalar-stack-probes-v1");assert.equal(v.cases.length,182);
let chain="",prev="a";for(let i=0;i<15;i++){const next="step"+i;chain+="const "+next+"=chunk("+prev+");\n";prev=next;}
const chainSource="fnc chunk(int a):int{return a"+"+1".repeat(17)+";}\nfnc probe(int a):int{"+chain+"return "+prev+";}\n";
const branchSource="fnc probe(int a,int b):int{const s=a+b; if a eq b then return b-a; fi return s-b;}\n";
const literal=x=>{assert(/^-?\d+$/.test(x));return x==="-9223372036854775808"?"(-9223372036854775807 - 1)":x;};
const d=mkdtempSync(join(tmpdir(),"atto-forge-chunks-"));
const results=[];let pass=0,traps=0,compileFail=0,executeFail=0;
try{
 const driver=join(d,"driver.cpp");
 writeFileSync(driver,'#include <cstdint>\n#include <iostream>\nextern "C" std::int64_t oresforge_entry();\nint main(){std::cout << oresforge_entry() << "\\n";}\n');
 for(const [i,c] of v.cases.entries()){
  const input=join(d,i+".atto"),asm=join(d,i+".s");
  writeFileSync(input,(c.probe==="chain"?chainSource:branchSource)+"pub fnc main():int{return probe("+c.inputs.map(literal).join(",")+");}\n");
  const comp=spawnSync(compiler,["emit-call-asm","x86_64",input],{encoding:"utf8",timeout:20000});
  if(comp.status!==0||comp.error||comp.signal||!comp.stdout.trim()){compileFail++;results.push({i,stage:"compile",detail:String(comp.stderr||comp.error||"").slice(0,300)});continue;}
  writeFileSync(asm,comp.stdout);
  for(const opt of ["0","2"]){
   const exe=join(d,i+"-"+opt+".elf");
   const link=spawnSync("g++",["-O"+opt,"-x","assembler",asm,"-x","c++",driver,"-o",exe],{encoding:"utf8",timeout:20000});
   if(link.status!==0||link.error||link.signal){compileFail++;results.push({i,opt,stage:"link",detail:String(link.stderr||link.error||"").slice(0,300)});continue;}
   const r=spawnSync(exe,[],{encoding:"utf8",timeout:5000});
   const ok=!r.error&&(c.status===70?r.signal==="SIGILL"&&r.stdout==="":r.status===0&&r.signal===null&&r.stdout===c.out+"\n");
   if(ok){pass++;traps+=Number(c.status===70);}else{executeFail++;results.push({i,opt,stage:"execute",expected:c.status,status:r.status,signal:r.signal,stdout:r.stdout,stderr:r.stderr?.slice(0,300)});}
  }
 }
 console.log(JSON.stringify({lane:"forge-semantic-variant",pass,traps,compileFail,executeFail,results}));
 assert.equal(compileFail,0);assert.equal(executeFail,0);assert.equal(pass,364);assert.equal(traps,108);
 console.log("FORGE_SCALAR_SEMANTIC_VARIANT_PASS cases=364 traps=108");
}finally{rmSync(d,{recursive:true,force:true});}
