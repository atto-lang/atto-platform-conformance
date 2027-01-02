// Executed signed-i64 examples only. No claim about arbitrary RIR regions.
import {xorGuests} from './xor-guests-v2.mjs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';

const {JS_COMPILER,JS_WORKER_COMPILER,FORGE_SCALAR,FORGE_INCLUDE}=process.env;
for(const path of [JS_COMPILER,JS_WORKER_COMPILER,FORGE_SCALAR,FORGE_INCLUDE])
  assert.ok(path&&isAbsolute(path),'absolute compiler and include paths required');
const {compileProgramV2}=await import(pathToFileURL(JS_COMPILER));
const {transpile_to_worker}=await import(pathToFileURL(JS_WORKER_COMPILER));
const dir=mkdtempSync(join(tmpdir(),'atto-xor-'));
function run(file,args,stdout='',timeout=5000){
  const child=spawnSync(file,args,{timeout,killSignal:'SIGKILL',maxBuffer:65536,encoding:'utf8'});
  if(child.error)throw child.error;
  assert.equal(child.signal,null);
  assert.equal(child.status,0,child.stderr);
  assert.equal(child.stderr,'');
  assert.equal(child.stdout,stdout);
}
const guest=`
  import assert from 'node:assert/strict';
  import {pathToFileURL} from 'node:url';
  const mod=await import(pathToFileURL(process.argv[1]));
  if(process.argv[2]==='worker'){
    const t=await mod.create_tenant({tenant:'xor',generation:1});
    assert.deepEqual(await t.on_message(),{value:'42',stdout:'',actors:0});
  }else assert.equal(mod.main(),42n);
  console.log('OK');
`;
try{
  const cases=xorGuests();
  assert.equal(cases.filter(c=>c.id.startsWith('xor-fixed-')).length,6);
  assert.equal(cases.filter(c=>c.id.startsWith('xor-mutable-')).length,6);
  for(const {id,source} of cases)check(id,source);
  checkArrows();
  console.log(JSON.stringify({fixed:6,mutable:6,lanes:['forge','js','js-worker'],status:'EXECUTED_SCALAR_ONLY'}));
}finally{rmSync(dir,{recursive:true,force:true});}

function check(id,source){
  const base=join(dir,id);
  writeFileSync(base+'.atto',source,{flag:'wx'});
  run(FORGE_SCALAR,[base+'.atto','-o',base+'.cpp'],'',30000);
  run('c++',['-std=c++20','-O1','-I',FORGE_INCLUDE,base+'.cpp','-o',base],'',30000);
  run(base,[],'42\n');
  for(const [lane,code] of [['scalar',compileProgramV2(source)],['worker',transpile_to_worker(source).module_source]]){
    const path=base+'-'+lane+'.mjs';
    writeFileSync(path,code,{flag:'wx'});
    run(process.execPath,['--input-type=module','-e',guest,path,lane],'OK\n');
  }
}

// The three scalar lanes overlap on integers. Preserve exact source text and
// demand the semantic diagnostic. A parse failure never earns denial credit.
function checkArrows(){
  const contract=JSON.parse(readFileSync(new URL('../contracts/arrow-borrow-v1.json',import.meta.url)));
  assert.equal(contract.schema,'atto.arrow-borrow.target.v1');
  const one=id=>{
    const found=contract.cases.filter(c=>c.id===id);
    assert.equal(found.length,1,id);
    return found[0];
  };
  const copy=one('int-copy');
  assert.equal(copy.kind,'execute');assert.equal(copy.expected,42);
  check(copy.id,copy.source);
  const self=one('int-self-set');
  assert.equal(self.kind,'reject');assert.equal(self.expected,'self-move');
  for(const compile of [compileProgramV2,transpile_to_worker])
    assert.throws(()=>compile(self.source),{code:'E_SELF_MOVE'});
  const path=join(dir,'self.atto');
  const out=join(dir,'self.cpp');
  writeFileSync(path,self.source,{flag:'wx'});
  const bad=spawnSync(FORGE_SCALAR,[path,'-o',out],{timeout:5000,killSignal:'SIGKILL',encoding:'utf8',maxBuffer:65536});
  if(bad.error)throw bad.error;
  assert.equal(bad.signal,null);assert.equal(bad.status,2);
  assert.equal(bad.stdout,'');assert.equal(existsSync(out),false);
  assert.match(bad.stderr,/^E_SELF_MOVE byte=[0-9]+\n$/);
  assert.equal(Number(bad.stderr.split('=')[1]),self.source.indexOf('set a'));
  console.log('PASS int-copy and int-self-set on three scalar lanes');
}
