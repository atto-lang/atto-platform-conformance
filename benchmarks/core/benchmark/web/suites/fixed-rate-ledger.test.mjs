import test from 'node:test';
import {summarizeFixedRate} from './fixed-rate-ledger.mjs';
function testControls(check) {
 const requests=[{id:0,scheduled_ns:0,sent_ns:0,completed_ns:2,outcome:"ok"},{id:1,scheduled_ns:10,sent_ns:18,completed_ns:23,outcome:"ok"},{id:2,scheduled_ns:20,sent_ns:21,completed_ns:32,outcome:"timeout"},{id:3,scheduled_ns:30,sent_ns:null,completed_ns:null,outcome:"unsent"}];
 const base={duration_ns:40,period_ns:10,requests};
 const r=check(base);
 if(r.p99_ns!==13||r.p50_ns!==2||r.failure_fraction!==.5||r.late!==2||r.ok!==2)throw Error("scheduled latency/accounting");
 const bad=[{...base,requests:requests.slice(0,3)},{...base,period_ns:0},{...base,requests:[...requests.slice(0,3),{...requests[3],sent_ns:30}]},{...base,requests:requests.map((x,i)=>i===1?{...x,scheduled_ns:18}:x)},{...base,requests:requests.map((x,i)=>i===1?{...x,completed_ns:17}:x)},{...base,requests:requests.map((x,i)=>i===1?{...x,id:0}:x)},{...base,requests:requests.map((x,i)=>i===1?{...x,outcome:"skipped"}:x)}];
 for(const x of bad){let rejected=false;try{check(x)}catch{rejected=true}if(!rejected)throw Error("negative control")}
 return {positive:1,negative:bad.length};
}
test('schedule and omission controls',()=>console.log(JSON.stringify(testControls(summarizeFixedRate))));
