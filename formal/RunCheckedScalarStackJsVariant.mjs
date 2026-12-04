// Semantic variant, not byte-identical source admission. The 255 checked
// increments are grouped as 15 calls to a 17-operation function; compare
// full-width return values and exact overflow error classification.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
const [compiler,vectorsPath]=process.argv.slice(2);
const {compileProgramV2:compile}=await import(pathToFileURL(resolve(compiler)));
const vectors=JSON.parse(readFileSync(vectorsPath,"utf8"));
assert.equal(vectors.schema,"checked-scalar-stack-probes-v1");
assert.equal(vectors.cases.length,182);
assert.equal(vectors.cases.filter(c=>c.status===70).length,54);
let chain="a";for(let i=0;i<15;i++)chain="chunk("+chain+")";
const source="fnc chunk(int a):int{return a"+"+1".repeat(17)+";}\n"+
 "pub fnc chain(int a):int{return "+chain+";}\n"+
 "pub fnc branch(int a,int b):int{let s:int=a+b;return a eq b ? b-a : s-b;}\n";
const code=compile(source);
const guest=await import("data:text/javascript;charset=utf-8,"+encodeURIComponent(code));
let pass=0,traps=0;const failures=[];
for(const [i,c] of vectors.cases.entries()){
 const args=c.inputs.map(BigInt);
 let result,fault;try{result=guest[c.probe](...args);}catch(e){fault=e;}
 const ok=c.status===70?fault instanceof RangeError&&fault.name==="ArithmeticOverflowError"&&fault.code==="integer_overflow"&&fault.abiCode===65537:!fault&&result===BigInt(c.out);
 if(ok){pass++;traps+=Number(c.status===70);}
 else failures.push({i,expected:c.status,result:String(result),fault:String(fault||"")});
}
console.log(JSON.stringify({profile:"js-program-v2-segmented-chain",pass,traps,failures}));
assert.equal(pass,182);assert.equal(traps,54);
console.log("JS_SCALAR_SEMANTIC_VARIANT_PASS cases=182 traps=54");
