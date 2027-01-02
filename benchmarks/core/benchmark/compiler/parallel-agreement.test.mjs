import {compare_worker_reports} from './parallel-agreement.mjs';
function checks(){
 const base={mode:'rust-wasm',scope:'local_scalar_pilot',workload:'generated',seed:42,case_count:8,authenticated:false,performance_comparable:false};
 const reports=[1,2,4,8].map(workers=>({...base,workers,results:Array.from({length:8},(_,i)=>({id:'case_'+i,source_digest:'a'.repeat(64),expected:i,actual:i,artifact_digest:'b'.repeat(64),guest_elapsed_ns:workers}))}));
 if(!compare_worker_reports(reports).artifact_agreement)throw Error('valid rejected');
 const mutations=[r=>r.pop(),r=>r[3].workers=2,r=>r[2].seed=43,r=>r[2].results[0].actual=9,r=>r[3].results[0].artifact_digest='c'.repeat(64),r=>r[3].results[0].source_digest='c'.repeat(64),r=>r[3].results.reverse(),r=>r[3].authenticated=true,r=>r[0].results[1].id=r[0].results[0].id];
 for(const mutate of mutations){const copy=JSON.parse(JSON.stringify(reports));mutate(copy);let rejected=false;try{compare_worker_reports(copy)}catch{rejected=true}if(!rejected)throw Error('mutation admitted');}
 return 1+mutations.length;
}
console.log(`parallel observation checks: ${checks()}`);
