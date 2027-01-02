// Executed signed-i64 examples only. No claim about arbitrary RIR regions.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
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
const min=-(1n<<63n),max=~min;
const cases=[[min,-43n],[max,-43n],[-1n,min],[0n,max],[42n,0n],[42n,-1n]];
try{
  for(const [i,[x,mask]] of cases.entries()){
    // Compare the full forward value inside the guest before returning a
    // small status. A no-op pair would otherwise pass a round-trip test.
    const expected=BigInt.asIntN(64,x^mask);
    const source=`pub fnc main(): int {
      const x = ${x};
      const mask = ${mask};
      const middle = x ^^ mask;
      const back = middle ^^ mask;
      return if middle eq ${expected} then if back eq x then 42 else 1 fi else 2 fi;
    }\n`;
    const base=join(dir,String(i));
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
  console.log(JSON.stringify({cases:cases.length,lanes:['forge','js','js-worker'],status:'EXECUTED_SCALAR_ONLY'}));
}finally{rmSync(dir,{recursive:true,force:true});}
