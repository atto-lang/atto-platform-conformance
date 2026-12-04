// Native Cranelift scalar object ABI, semantic variant with immutable val bindings.
// Driver optimization is independent of Cranelift's own emission configuration.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
const [compilerArg,vectorPath]=process.argv.slice(2);
const compiler=resolve(compilerArg),v=JSON.parse(readFileSync(vectorPath,"utf8"));
assert.equal(v.schema,"checked-scalar-stack-probes-v1");assert.equal(v.cases.length,182);
const cInt=s=>{assert(/^-?\d+$/.test(s));return s==="-9223372036854775808"?"INT64_MIN":s.startsWith("-")?"(-INT64_C("+s.slice(1)+"))":"INT64_C("+s+")";};
let chain="",prev="a";for(let i=0;i<15;i++){const next="step"+i;chain+="val "+next+"="+prev+"+1".repeat(17)+";\n";prev=next;}
// Specialize the second argument over the finite vector inventory. Runtime a
// remains a parameter; this does not prove dynamic two-parameter admission.
const sources=[{probe:"chain",source:"fnc main(a:int):int{"+chain+"return "+prev+";}\n",rows:v.cases.filter(c=>c.probe==="chain")}];
const rhs=[...new Set(v.cases.filter(c=>c.probe==="branch").map(c=>c.inputs[1]))];
assert.equal(rhs.length,13);
for(const [i,b] of rhs.entries()){
 assert(/^-?\d+$/.test(b));
 const lit=b==="-9223372036854775808"?"(-9223372036854775807 - 1)":"("+b+")";
 sources.push({probe:"branch-"+i,source:"fnc main(a:int):int{val s=a+"+lit+";do switch a over case "+b+": return "+lit+"-a; default: return s-"+lit+"; end}\n",rows:v.cases.filter(c=>c.probe==="branch"&&c.inputs[1]===b)});
}
const d=mkdtempSync(join(tmpdir(),"atto-cranelift-scalar-"));
const failures=[];let pass=0,traps=0,compileFail=0,executeFail=0;
try{
 for(const {probe,source,rows} of sources){
  const input=join(d,probe+".atto"),obj=join(d,probe+".o"),driver=join(d,probe+".c");
  writeFileSync(input,source);
  const comp=spawnSync(compiler,["emit-object",input],{timeout:60000});
  if(comp.status!==0||comp.error||comp.signal||comp.stdout.subarray(0,4).toString("hex")!=="7f454c46"){compileFail++;failures.push({probe,stage:"compile",detail:String(comp.stderr||comp.error||"").slice(0,500)});continue;}
  writeFileSync(obj,comp.stdout);
  const nm=spawnSync("nm",["-u",obj],{encoding:"utf8",timeout:30000});
  if(nm.status!==0||nm.error||nm.signal) console.log("GUEST_SYMBOL_INVENTORY_NOT_VERIFIED "+probe+" "+JSON.stringify({status:nm.status,signal:nm.signal,error:String(nm.error||""),stderr:nm.stderr}));
  else console.log("GUEST_UNDEFINED_SYMBOLS "+probe+" "+JSON.stringify(nm.stdout));
  const data=rows.map(c=>"{"+[cInt(c.inputs[0]),cInt(c.inputs[1]??"0"),String(c.status===70?1:0),cInt(c.out)].join(",")+"}").join(",\n");
  writeFileSync(driver,`#include <stdint.h>
#include <stdio.h>
#include <inttypes.h>
extern int32_t oreslang_scalar_entry(int64_t,int64_t,int64_t,int64_t,int64_t*);
struct row {int64_t a,b; int32_t status; int64_t out;};
static const struct row rows[]={${data}};
int main(void){
 unsigned pass=0,traps=0,fail=0;
 for(unsigned i=0;i<sizeof rows/sizeof rows[0];i++){
  int64_t out=${cInt(v.initialOutput)};
  int32_t status=oreslang_scalar_entry(rows[i].a,rows[i].b,0,0,&out);
  if(status!=rows[i].status||out!=rows[i].out){fprintf(stderr,"mismatch %u status=%d out=%" PRId64 "\\n",i,status,out);fail++;}
  else {pass++;if(status==1)traps++;}
 }
 printf("%u %u %u\\n",pass,traps,fail);return fail?1:0;
}
`);
  for(const opt of ["0","2"]){
   const exe=join(d,probe+"-"+opt);
   const link=spawnSync("cc",["-std=c11","-Wall","-Wextra","-Werror","-O"+opt,driver,obj,"-o",exe],{encoding:"utf8",timeout:20000});
   if(link.status!==0||link.error||link.signal){compileFail++;failures.push({probe,opt,stage:"link",detail:String(link.stderr||link.error||"").slice(0,500)});continue;}
   const run=spawnSync(exe,[],{encoding:"utf8",timeout:5000});
   const m=/^(\d+) (\d+) (\d+)\n$/.exec(run.stdout??"");
   if(m){pass+=Number(m[1]);traps+=Number(m[2]);executeFail+=Number(m[3]);}
   if(!m||run.status!==0||run.error||run.signal){failures.push({probe,opt,stage:"execute",status:run.status,signal:run.signal,detail:String(run.stderr||run.error||"").slice(0,500)});}
  }
 }
 console.log(JSON.stringify({lane:"cranelift-specialized-object",pass,traps,compileFail,executeFail,failures}));
 assert.equal(failures.length,0);assert.equal(compileFail,0);assert.equal(executeFail,0);assert.equal(pass,364);assert.equal(traps,108);
 console.log("CRANELIFT_SPECIALIZED_OBJECT_PASS cases=364 traps=108");
}finally{rmSync(d,{recursive:true,force:true});}
