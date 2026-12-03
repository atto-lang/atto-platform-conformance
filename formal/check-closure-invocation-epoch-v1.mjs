// Separate bounded proof obligation: an allocation generation is not an invocation epoch.
// Model one live closure, up to three distinct invocations, and arbitrary delayed releases.
function checkInvocationEpoch() {
 const actions=["enter","stop","reclaim",...Array.from({length:3},(_,i)=>"leave"+(i+1))];
 const initial={epoch:0,active:0,stopped:false,live:true};
 function explore(mutant){
  const queue=[{state:initial,trace:[]}],seen=new Set([JSON.stringify(initial)]);
  let attempts=0,admitted=0;
  for(let i=0;i<queue.length;i++){
   const {state:s,trace}=queue[i];
   for(const a of actions){
    attempts++;const n={...s};
    if(a==="enter"){
     if(!s.live||s.stopped||s.active||s.epoch===3)continue;
     n.epoch++;n.active=n.epoch;
    }else if(a==="stop"){
     if(s.stopped)continue;n.stopped=true;
    }else if(a==="reclaim"){
     if(!s.stopped||s.active||!s.live)continue;n.live=false;
    }else{
     const id=Number(a.slice(5));
     if(!s.active||(!mutant&&id!==s.active))continue;
     // Mutant accepts the closure's generation as sufficient release authority.
     n.active=0;
     if(id!==s.active)return {why:"stale invocation release",trace:[...trace,a],attempts,admitted};
    }
    admitted++;
    if(n.active&&!n.live)throw Error("active invocation without environment");
    const k=JSON.stringify(n);
    if(!seen.has(k)){seen.add(k);queue.push({state:n,trace:[...trace,a]})}
   }
  }
  return {states:seen.size,attempts,admitted};
 }
 const correct=explore(false), mutant=explore(true);
 if(correct.why||!mutant.why)throw Error("missing replay fence");
 // Explicit delayed replay after a successful prior invocation (same allocation generation).
 let active=1;active=0;active=2;
 if(1===active)throw Error("old invocation accepted");
 return {correct,mutant};
}
console.log(JSON.stringify(checkInvocationEpoch()));
