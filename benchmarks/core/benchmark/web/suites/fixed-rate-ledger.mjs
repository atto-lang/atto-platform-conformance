// Synthetic fixed-rate request ledger oracle; not an upstream harness or official score.
// Times are relative monotonic ns, with an integer-period offered schedule from zero.
// Every offered slot must be present, including unsent. Completion may occur during drain.
// Success rate below counts successes per offered window, not steady-state throughput.
export function summarizeFixedRate(input) {
 const int=x=>Number.isSafeInteger(x)&&x>=0;
 const keys=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join(",")===k;
 if(!keys(input,"duration_ns,period_ns,requests")||!int(input.duration_ns)||!int(input.period_ns)||!input.period_ns||!input.duration_ns||!Array.isArray(input.requests))throw Error("shape");
 const offered=Math.ceil(input.duration_ns/input.period_ns);
 if(offered<1||offered>1000000||input.requests.length!==offered)throw Error("schedule coverage");
 const latency=[];let errors=0,timeouts=0,unsent=0,late=0;
 for(let i=0;i<offered;i++){
  const r=input.requests[i],scheduled=i*input.period_ns;
  if(!keys(r,"completed_ns,id,outcome,scheduled_ns,sent_ns")||r.id!==i||r.scheduled_ns!==scheduled)throw Error("schedule mismatch");
  if(r.outcome==="unsent"){if(r.sent_ns!==null||r.completed_ns!==null)throw Error("unsent timestamps");unsent++;continue}
  if(!int(r.sent_ns)||r.sent_ns<scheduled||r.sent_ns>=input.duration_ns||!int(r.completed_ns)||r.completed_ns<r.sent_ns)throw Error("timestamps");
  if(r.sent_ns>scheduled)late++;
  if(r.outcome==="ok")latency.push(r.completed_ns-scheduled);
  else if(r.outcome==="error")errors++;
  else if(r.outcome==="timeout")timeouts++;
  else throw Error("outcome");
 }
 latency.sort((a,b)=>a-b);
 const ok=latency.length,quantile=q=>ok?latency[Math.ceil(ok*q)-1]:null;
 return {offered,ok,errors,timeouts,unsent,late,offered_rps:offered*1e9/input.duration_ns,success_per_offered_window_second:ok*1e9/input.duration_ns,failure_fraction:(errors+timeouts+unsent)/offered,p50_ns:quantile(.5),p99_ns:quantile(.99),p999_ns:quantile(.999)};
}
