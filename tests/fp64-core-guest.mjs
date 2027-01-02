// Run the canonical source with a generated entry on each target. On
// Rust/Wasm and dense JS also exercise dotted compiler-owned imports.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const [root,mode,compiler]=process.argv.slice(2);
assert.ok(['js','dense-js','llvm','wasm'].includes(mode));
const imports=mode==='wasm'||mode==='dense-js';
const core=readFileSync(join(root,'stdlib/core/fp64_storage.atto'),'utf8');
const dir=mkdtempSync(join(tmpdir(),'fp64-core-'));
const max=9223372036854775807n, limit=max/8n;
const cases=[];
for(const length of [-1n,0n,1n,2n,256n,limit,limit+1n,max]){
  for(const budget of [-1n,0n,7n,8n,16n,2047n,2048n,max-8n,max]){
    const ok=length>=0n&&length*8n<=budget;
    cases.push(['fp64_storage_fits('+length+', '+budget+')',ok]);
    for(const i of [-1n,0n,1n,length-1n,length,4294967296n,max]){
      cases.push(['fp64_index_fits('+length+', '+budget+', '+i+')',ok&&i>=0n&&i<length]);
    }
  }
}
function invoke(bin,args,want=0){
 const p=spawnSync(bin,args,{encoding:'utf8',timeout:30000});
 assert.ifError(p.error);assert.equal(p.signal,null);assert.equal(p.status,want,p.stderr);
}
let count=0;
async function run(lib,items,want){
 const source=lib+'\npub fnc main(): int {\n'+items.map(([expr,value])=>
   'if '+expr+' neq '+value+' do return 7; fi').join('\n')+'\nreturn 42; }';
 const base=join(dir,'case'+count++);
 if(mode==='dense-js'){
   const js=await import(pathToFileURL(resolve(compiler)).href);
   writeFileSync(base+'.mjs',js.compileDenseFP64(source));
   const guest=(await import(pathToFileURL(base+'.mjs').href)).instantiate(0).exports;
   assert.equal(guest.main(),BigInt(want));
   assert.equal(guest.panic_code.value,0);
   return;
 }
 if(mode==='js'){
   const js=await import(pathToFileURL(resolve(compiler)).href);
   writeFileSync(base+'.mjs',js.compileProgramV2(source));
   assert.equal((await import(pathToFileURL(base+'.mjs').href)).main(),BigInt(want));
   return;
 }
 writeFileSync(base+'.atto',source);
 if(mode==='llvm'){
   invoke(compiler,[base+'.atto','-o',base+'.ll','--emit-llvm']);
   for(const opt of ['-O0','-O2']){
     invoke('clang',[opt,base+'.ll','-o',base]);
     invoke(base,[],want);
   }
 }else{
   invoke(compiler,[base+'.atto','-o',base+'.wasm']);
   const mod=new WebAssembly.Module(readFileSync(base+'.wasm'));
   assert.deepEqual(WebAssembly.Module.imports(mod),[]);
   assert.equal(new WebAssembly.Instance(mod).exports.main(),BigInt(want));
 }
}
try{
 for(let i=0;i<cases.length;i+=32)await run(core,cases.slice(i,i+32),42);
 if(imports){
   const qualified=cases.map(([call,expected])=>['fp64_storage.'+call,expected]);
   for(let i=0;i<qualified.length;i+=32){
     await run('import module fp64_storage from core.fp64_storage;',qualified.slice(i,i+32),42);
   }
 }
 for(const [from,to,expr] of [
  ['index >= length','index > length','fp64_index_fits(2, 16, 2)'],
  ['length * 8','length * 4','fp64_storage_fits(2, 8)']
 ]){
  const mutant=core.replace(from,to);assert.notEqual(core,mutant);
  await run(mutant,[[expr,false]],7);
 }
 assert.equal(cases.length,576);
 assert.equal(count,imports?38:20);
 console.log('FP64_CORE_PASS',mode,cases.length,'source checks',imports?576:0,'import checks',count,'programs');

 // Both emitters import the same public API. Use exact mathematical
 // rounding on the host, including overflow that must reject placement.
 if(imports){
   const placements=[];
   for(const [used,capacity] of [[-1n,8n],[0n,0n],[0n,16n],[1n,16n],[1n,15n],
       [7n,8n],[16n,8n],[max-7n,max],[max,max]]) {
     for(const alignment of [-1n,0n,1n,3n,8n,1n<<62n]){
       for(const size of [-1n,0n,1n,8n,max]){
         const valid=used>=0n&&capacity>=used&&size>=0n&&alignment>0n&&
            (alignment & (alignment-1n))===0n;
         const start=valid?((used+alignment-1n)/alignment)*alignment:0n;
         const next=valid&&start+size<=capacity?start+size:used;
         const call='arena.advance('+[used,capacity,size,alignment].join(',')+')';
         placements.push([call,next]);
       }
     }
   }
   for(let i=0;i<placements.length;i+=16)
     await run('import module arena from alloc.arena;',placements.slice(i,i+16),42);
   assert.equal(placements.length,270);
   assert.equal(count,55);
   console.log('FP64_ALLOC_PASS',mode,placements.length,'alignment checks');
 }
}finally{rmSync(dir,{recursive:true,force:true});}
