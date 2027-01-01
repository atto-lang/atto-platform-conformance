import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { run_pilot } from './scalar-pilot.mjs';
import { generate_corpus } from './scalar-corpus.mjs';

// Trusted local launchers. This orchestrates independent compiler invocations,
// not parallel compiler internals or an isolated resource profile.
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
function need(ok, message) { if (!ok) throw Error(message); }
export function merge_shards(mode, count, seed, workers, reports) {
  need(['java','rust-wasm','llvm-native'].includes(mode), 'invalid mode');
  need([1,2,4,8].includes(workers) && workers <= count, 'invalid worker count');
  const expected = generate_corpus(count,seed,{exit_safe:true});
  need(Array.isArray(reports) && reports.length === workers, 'shard census');
  const byId = new Map(), seen = new Set();
  for (const r of reports) {
    const shard = workers === 1 ? 0 : r?.shard_index;
    need(r && r.mode === mode && r.scope === 'local_scalar_pilot' &&
      r.workload === 'generated' && r.seed === seed && r.authenticated === false &&
      r.performance_comparable === false, 'report identity');
    need(Number.isInteger(shard) && shard >= 0 && shard < workers && !seen.has(shard) &&
      (workers === 1 ? r.shard_count === undefined && r.shard_index === undefined : r.shard_count === workers), 'shard identity');
    seen.add(shard);
    const members = expected.filter((_,i)=>i%workers===shard);
    need(r.case_count === members.length && Array.isArray(r.results) && r.results.length === members.length, 'shard coverage');
    for (let i=0;i<members.length;i++) {
      const f=members[i], v=r.results[i], id=f.path.slice(0,-5);
      need(v && v.id===id && !byId.has(id) && v.source_digest===sha256(f.source) &&
        v.expected===f.expected && v.actual===f.expected, 'case mismatch');
      const duration=x=>Number.isSafeInteger(x)&&x>0;
      need(duration(v.guest_elapsed_ns) && (mode==='java' ?
        v.compile_elapsed_ns===null && v.artifact_digest===null :
        duration(v.compile_elapsed_ns) && typeof v.artifact_digest==='string' && /^[a-f0-9]{64}$/.test(v.artifact_digest)), 'invalid phase observations');
      byId.set(id,v);
    }
  }
  return {mode,scope:'local_scalar_pilot',workload:'generated',seed,case_count:count,
    authenticated:false,performance_comparable:false,workers,
    results:expected.map(f=>byId.get(f.path.slice(0,-5)))};
}
function worker(options) {
  return new Promise((resolve,reject)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:options});
    let report, messages=0;
    w.on('message',value=>{ report=value;messages++; });
    w.once('error',reject);
    w.once('exit',code=>{
      if(code!==0||messages!==1) reject(Error('worker did not produce one successful report'));
      else resolve(report);
    });
  });
}
export async function run_parallel(mode,executable,count,seed,workers,budget_ms=300000) {
  need([1,2,4,8].includes(workers)&&Number.isInteger(count)&&workers<=count,'invalid worker count');
  generate_corpus(count,seed,{exit_safe:true});
  need(Number.isSafeInteger(budget_ms)&&budget_ms>=1&&budget_ms<=3600000,'invalid budget');
  // Await every worker even on failure; do not publish partial results.
  // The time budget applies per worker, not an enforced whole-process-tree deadline.
  const started=process.hrtime.bigint();
  const done=await Promise.allSettled(Array.from({length:workers},(_,shard_index)=>
    worker({mode,executable,count,seed,budget_ms,shard_index,shard_count:workers})));
  if(done.some(x=>x.status!=='fulfilled')) throw Error('parallel build failed; no report published');
  return {...merge_shards(mode,count,seed,workers,done.map(x=>x.value)),
    host_wall_elapsed_ns:Number(process.hrtime.bigint()-started)};
}
if(!isMainThread) {
  const {mode,executable,...options}=workerData;
  parentPort.postMessage(run_pilot(mode,executable,options));
} else if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  if(![7,8].includes(process.argv.length)) throw Error('usage: node parallel-pilot.mjs MODE ABSOLUTE_EXECUTABLE COUNT SEED WORKERS [BUDGET_MS]');
  const [mode,executable,count,seed,workers,budget]=process.argv.slice(2);
  console.log(JSON.stringify(await run_parallel(mode,executable,Number(count),Number(seed),Number(workers),budget===undefined?300000:Number(budget)),null,2));
}
