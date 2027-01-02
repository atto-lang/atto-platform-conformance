// Trusted local stage-0 scalar launchers only. Not a sandbox or compiler attestation.
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,lstatSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,isAbsolute} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {generate_corpus} from './scalar-corpus.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
function need(ok,message){if(!ok)throw Error(message);}
function run(program,args,cwd,deadline){
  const remaining=Number((deadline-process.hrtime.bigint())/1000000n);
  need(remaining>0,'pilot deadline');
  const start=process.hrtime.bigint();
  const p=spawnSync(program,args,{cwd,shell:false,timeout:Math.min(remaining,15000),maxBuffer:1024*1024,stdio:['ignore','pipe','pipe'],killSignal:'SIGKILL'});
  need(!p.error&&!p.signal&&p.status===0,'failed stage: '+program);
  need(p.stderr.length===0,'unexpected stage diagnostics');
  return {stdout:p.stdout,elapsed_ns:Number(process.hrtime.bigint()-start)};
}
function artifact(path,max){
  const stat=lstatSync(path);
  need(stat.isFile()&&stat.size>0&&stat.size<=max,'invalid artifact');
  return readFileSync(path);
}
export function stage0_pilot(mode,launcher,count,seed,{cxx,include,budget_ms=300000}={}){
  need(['forge-scalar-aot','cranelift-scalar-jit'].includes(mode)&&isAbsolute(launcher),'invalid mode/launcher');
  need(Number.isSafeInteger(budget_ms)&&budget_ms>0&&budget_ms<=3600000,'invalid budget');
  if(mode==='forge-scalar-aot')need(typeof cxx==='string'&&isAbsolute(cxx)&&typeof include==='string'&&isAbsolute(include),'Forge requires explicit C++ and include paths');
  const corpus=generate_corpus(count,seed,{exit_safe:true});
  const deadline=process.hrtime.bigint()+BigInt(budget_ms)*1000000n;
  const root=mkdtempSync(join(tmpdir(),'atto-stage0-'));
  try{
    const results=[];
    for(const row of corpus){
      const source=join(root,row.path), cpp=join(root,'guest.cpp'), exe=join(root,'guest');
      writeFileSync(source,row.source,{flag:'wx'});
      let emitted=null,linked=null,guest,artifact_digest=null;
      if(mode==='forge-scalar-aot'){
        emitted=run(launcher,[source,'-o',cpp],root,deadline);
        const generated=artifact(cpp,4*1024*1024);
        linked=run(cxx,['-std=c++20','-I',include,cpp,'-o',exe],root,deadline);
        const binary=artifact(exe,64*1024*1024);
        need(binary.length>=64&&binary.subarray(0,4).equals(Buffer.from([127,69,76,70]))&&binary[4]===2,'expected ELF64 native artifact');
        guest=run(exe,[],root,deadline);
        artifact_digest=hash(generated);
      }else{
        // The public CLI combines native JIT compilation and execution.
        guest=run(launcher,['run',source],root,deadline);
      }
      need(guest.stdout.toString()===String(row.expected)+'\n','guest output mismatch');
      need(readFileSync(source,'utf8')===row.source,'source modified');
      results.push({id:row.path.slice(0,-5),source_digest:hash(row.source),expected:row.expected,actual:row.expected,
        generated_cpp_digest:artifact_digest,emit_elapsed_ns:emitted?.elapsed_ns??null,
        link_elapsed_ns:linked?.elapsed_ns??null,guest_or_jit_run_elapsed_ns:guest.elapsed_ns});
      rmSync(source);
      if(mode==='forge-scalar-aot'){rmSync(cpp);rmSync(exe);}
    }
    return {mode,scope:'local_stage0_scalar',case_count:count,seed,authenticated:false,performance_comparable:false,compiler_parity:'not_verified',results};
  }finally{rmSync(root,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [mode,launcher,count,seed,cxx,include]=process.argv.slice(2);
  console.log(JSON.stringify(stage0_pilot(mode,launcher,Number(count),Number(seed),{cxx,include}),null,2));
}
