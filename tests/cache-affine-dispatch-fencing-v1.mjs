// Cache-affine dispatch reference: bounded model, not production code.
function verify(){
 const N=2,C=2,G=2;
 const init=[{phase:"q",lane:0,gen:0},{phase:"q",lane:1,gen:0}];
 function step(s,a,mut=""){
  const x=s[a.i];const next=s.map(v=>({...v}));const y=next[a.i];
  if(a.op==="claim"){
   if(x.phase!=="q"||x.lane!==a.lane||(x.gen!==a.gen&&mut!=="stale-claim"))return null;
   y.phase="r";
  }else if(a.op==="move"){
   if((x.phase!=="q"&&!(mut==="running-move"&&x.phase==="r"))||x.gen===G||x.lane===a.lane)return null;
   y.lane=a.lane;y.gen++;
  }else if(a.op==="finish"){
   if(x.phase!=="r"||x.lane!==a.lane||x.gen!==a.gen||x.gen===G)return null;
   y.phase="q";y.gen++;
  }else if(a.op==="retire"){
   if(x.phase!=="q"||x.gen===G)return null;
   y.phase="dead";y.gen++;
  }else if(a.op==="restart"){
   if(x.phase!=="dead"||x.gen===G)return null;
   y.phase="q";y.gen++;y.lane=a.lane;
  }
  return next;
 }
 const actions=[];
 for(let i=0;i<N;i++)for(let lane=0;lane<C;lane++){
  for(let gen=0;gen<=G;gen++)for(const op of ["claim","finish"])actions.push({op,i,lane,gen});
  for(const op of ["move","retire","restart"])actions.push({op,i,lane});
 }
 const key=s=>JSON.stringify(s);
 const seen=new Set([key(init)]),todo=[init];let attempted=0,accepted=0,stale=0;const mutants={"stale-claim":0,"running-move":0};
 function assert(ok,msg){if(!ok)throw Error(msg);}
 for(let k=0;k<todo.length;k++){
  const s=todo[k]; for(const a of actions){
   const x=s[a.i]; const expected=a.op==="claim"?x.phase==="q"&&x.lane===a.lane&&x.gen===a.gen:a.op==="finish"?x.phase==="r"&&x.lane===a.lane&&x.gen===a.gen&&x.gen<G:a.op==="move"?x.phase==="q"&&x.lane!==a.lane&&x.gen<G:a.op==="retire"?x.phase==="q"&&x.gen<G:x.phase==="dead"&&x.gen<G;
   const before=key(s), t=step(s,a);attempted++;
   assert(Boolean(t)===expected,"admission");
   assert(key(s)===before,"failure/input atomicity");
   if(a.op==="claim"&&a.gen!==x.gen){stale++;assert(!t,"stale claim");}
   if(t){accepted++;const y=t[a.i];assert(t.every((v,i)=>i===a.i||JSON.stringify(v)===JSON.stringify(s[i])),"actor isolation");assert(y.gen>=x.gen&&y.gen<=G,"generation");assert(y.gen===x.gen+(a.op==="claim"?0:1),"generation transition");assert(x.phase!=="r"||a.op==="finish","running ownership");assert(y.phase===(a.op==="claim"?"r":a.op==="retire"?"dead":"q"),"phase");const id=key(t);if(!seen.has(id)){seen.add(id);todo.push(t);}}
   for(const m of Object.keys(mutants)){if(Boolean(step(s,a,m))!==expected)mutants[m]++;}
  }
 }
 let sweeps=0,maxProbes=0,brokenSweep=0;
 // One global probe every K calls. A continuously eligible target is probed
 // within lanes*K calls, assuming the scheduler keeps invoking this policy.
 for(let lanes=1;lanes<=8;lanes++)for(let K=1;K<=5;K++)for(let cursor=0;cursor<lanes;cursor++)for(let phase=0;phase<K;phase++)for(let target=0;target<lanes;target++){
  let c=cursor,p=phase,found=0,broken=0;
  for(let i=1;i<=lanes*K;i++){if(p===K-1){if(c===target&&!found)found=i;if(cursor===target)broken=1;c=(c+1)%lanes;}p=(p+1)%K;}
  assert(found>0,"bounded global probe");sweeps++;maxProbes=Math.max(maxProbes,found);if(!broken)brokenSweep++;
 }
 assert(Object.values(mutants).every(n=>n>0)&&brokenSweep>0,"mutants detected");
 return {states:seen.size,attempted,accepted,stale,mutants,sweeps,maxProbes,brokenSweep,scope:"bounded abstract reference only; no production refinement or scheduler liveness proof"};
}
console.log(JSON.stringify(verify()));
