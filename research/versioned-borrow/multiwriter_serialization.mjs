// Finite SC abstraction of two writers, each with acquire/validate/commit/release phases.
// It proves mutual exclusion and contiguous publication numbering only within this model.
function model(){const start={owners:[],gen:0,done:[0,0],pending:null,phases:[0,0],seen:[]};const key=JSON.stringify;
 function* moves(s,fault){for(let i=0;i<2;i++){if(s.phases[i]===0&& (s.owners.length===0||fault==="no_lock"))yield [`writer${i} acquire`,{...s,owners:[...s.owners,i],phases:s.phases.map((x,j)=>j===i?1:x)}];
 if(s.phases[i]===1)yield [`writer${i} validate batch`,{...s,phases:s.phases.map((x,j)=>j===i?2:x)}];
 if(s.phases[i]===2)yield [`writer${i} commit`,{...s,gen:s.gen+1,done:[...s.done,s.gen+1],phases:s.phases.map((x,j)=>j===i?3:x)}];
 if(s.phases[i]===3)yield [`writer${i} release`,{...s,owners:s.owners.filter(x=>x!==i),phases:s.phases.map((x,j)=>j===i?0:x)}];}}
 function bad(s){if(s.owners.length>1)return "mutual exclusion violated";if(s.done.length!==s.gen)return "lost/duplicate publication";if(s.done.some((v,i)=>v!==i+1))return "publication order not linearized";return null;}
 function explore(f){let q=[start],parents=[null],seen=new Set([key(start)]),edges=0;for(let i=0;i<q.length;i++){let s=q[i],v=bad(s);if(v){let trace=[],j=i;while(parents[j]){let [p,l]=parents[j];trace.push(l);j=p;}return {states:q.length,edges,violation:v,trace:trace.reverse()};}for(const [l,n] of moves(s,f)){edges++;let k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);parents.push([i,l]);}}}return {states:q.length,edges,violation:null};}
 const results=[null,"no_lock"].map(f=>({fault:f||"baseline",...explore(f)}));if(results.some((r,i)=>Boolean(r.violation)!==Boolean(i)))throw Error(JSON.stringify(results));return results;}
for(const r of model())console.log(JSON.stringify(r));
