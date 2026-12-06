// Finite SC abstraction: two writers, one publication per writer.
// Each writer captures a candidate from the generation observed at validation.
function model(){
 const start={owners:[],gen:0,value:0,expected:0,phase:[0,0],base:[null,null],candidate:[null,null]};
 const key=JSON.stringify;
 function* moves(s,fault){
  for(let i=0;i<2;i++){
   if(s.phase[i]===0&&(s.owners.length===0||fault==="no_lock"))yield [`writer${i} acquire`,{...s,owners:[...s.owners,i],phase:s.phase.map((v,j)=>j===i?1:v)}];
   if(s.phase[i]===1)yield [`writer${i} validate`,{...s,base:s.base.map((v,j)=>j===i?s.gen:v),candidate:s.candidate.map((v,j)=>j===i?s.value+1:v),phase:s.phase.map((v,j)=>j===i?2:v)}];
   if(s.phase[i]===2)yield [`writer${i} commit`,{...s,value:s.candidate[i],gen:s.gen+1,expected:s.expected+1,phase:s.phase.map((v,j)=>j===i?3:v)}];
   if(s.phase[i]===3)yield [`writer${i} release`,{...s,owners:s.owners.filter(v=>v!==i),phase:s.phase.map((v,j)=>j===i?4:v)}];
  }
 }
 function invariant(s){if(s.owners.length>1)return "two writers own the critical section";if(s.value!==s.expected)return "lost writer update from stale staged candidate";if(s.gen!==s.expected)return "publication generation mismatch";return null;}
 function explore(fault){const q=[start],parents=[null],seen=new Set([key(start)]);let edges=0;
  for(let i=0;i<q.length;i++){const s=q[i],v=invariant(s);if(v){const trace=[];let j=i;while(parents[j]){const [p,l]=parents[j];trace.push(l);j=p;}return {states:q.length,edges,violation:v,trace:trace.reverse()};}
   for(const [label,n] of moves(s,fault)){edges++;const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);parents.push([i,label]);}}
  }return {states:q.length,edges,violation:null};}
 const good=explore(null),bad=explore("no_lock");if(good.violation||!bad.violation)throw Error(JSON.stringify({good,bad}));
 return [{fault:"serialized baseline",...good},{fault:"lock removed",...bad}];
}
for(const r of model())console.log(JSON.stringify(r));
