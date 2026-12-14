// HOST_ONLY: bounded abstract drain model; no implementation refinement claim.
function verifyDrain(){
  const start={generation:1,phase:"live",turns:[0,0],readers:0,writer:-1};
  // turn 0 idle, 1 running, 2 suspended, 3 cancelling; leases per turn implicit in readers bitmask/writer.
  const actions=[];
  for(let i=0;i<2;i++)for(let g=1;g<=2;g++)for(const op of ["enter","read","write","release","suspend","resume","cancel","unwind","finish"])actions.push([op,i,g]);
  actions.push(["stop",0,0],["restart",0,0]);
  const key=s=>JSON.stringify(s);
  function step(s,[op,i,g],mutant){
    const n=JSON.parse(key(s)),live=g===s.generation||mutant==="stale-generation",t=s.turns[i],has=(s.readers&(1<<i))!==0||s.writer===i;
    let accepted=false;
    if(op==="stop"&&s.phase==="live"){n.phase="draining";accepted=true;for(let j=0;j<2;j++)if(n.turns[j])n.turns[j]=3;}
    if(op==="restart"&&s.phase==="draining"&&s.generation<2&&(s.turns.every(x=>x===0)&&s.readers===0&&s.writer===-1||mutant==="early-restart")){
      n.phase="live";n.generation++;accepted=true;
    }
    if(!live)return [n,accepted];
    if(op==="enter"&&s.phase==="live"&&t===0){n.turns[i]=1;accepted=true;}
    if(op==="read"&&s.phase==="live"&&t===1&&!has&&(s.writer===-1||mutant==="reader-with-writer")){n.readers|=1<<i;accepted=true;}
    if(op==="write"&&s.phase==="live"&&t===1&&!has&&s.writer===-1&&(s.readers===0||mutant==="writer-with-reader")){n.writer=i;accepted=true;}
    if(op==="release"&&has&&(t===1||t===3)){n.readers&=~(1<<i);if(s.writer===i)n.writer=-1;accepted=true;}
    if(op==="suspend"&&s.phase==="live"&&t===1&&(!has||mutant==="suspend-with-loan")){n.turns[i]=2;accepted=true;}
    if(op==="resume"&&s.phase==="live"&&t===2){n.turns[i]=1;accepted=true;}
    if(op==="cancel"&&(t===1||t===2)){n.turns[i]=3;accepted=true;if(mutant==="cancel-releases-early"){n.readers&=~(1<<i);if(s.writer===i)n.writer=-1;}}
    if(op==="unwind"&&t===3){n.readers&=~(1<<i);if(s.writer===i)n.writer=-1;n.turns[i]=0;accepted=true;}
    if(op==="finish"&&t===1&&(!has||mutant==="finish-with-loan")){n.turns[i]=0;accepted=true;}
    return [n,accepted];
  }
  function invariant(s,a,n,ok){
    const [op,i,g]=a;
    if(n.writer!==-1&&n.readers!==0)return "reader/writer exclusion";
    for(let j=0;j<2;j++)if((n.readers&(1<<j))||n.writer===j)if(![1,3].includes(n.turns[j]))return "lease must have physical owner";
    if(n.phase==="draining"&&n.turns.some(t=>t!==0&&t!==3))return "drain closes logical execution";
    if(n.generation!==s.generation&&(op!=="restart"||s.turns.some(Boolean)||s.readers||s.writer!==-1))return "restart before physical quiescence";
    if(g!==0&&g!==s.generation&&ok)return "stale generation accepted";
    if(!ok&&key(n)!==key(s))return "rejected operation mutates";
    if(op==="cancel"||op==="stop")if(s.readers!==n.readers||s.writer!==n.writer)return "logical cancellation reclaimed physical loan";
    if(ok&&g!==0&&(s.readers&(1<<(1-i)))!==(n.readers&(1<<(1-i))))return "peer read loan corrupted";
    if(ok&&g!==0&&s.writer===1-i&&n.writer!==s.writer)return "peer write loan corrupted";
    return null;
  }
  function explore(mutant){
    const seen=new Set([key(start)]),q=[{s:start,trace:[]}];let edges=0;
    for(let j=0;j<q.length;j++)for(const a of actions){
      const {s,trace}=q[j],[n,ok]=step(s,a,mutant);edges++;
      const reason=invariant(s,a,n,ok);
      if(reason)return {reason,trace:[...trace,a]};
      if(!seen.has(key(n))){seen.add(key(n));q.push({s:n,trace:[...trace,a]});}
    }
    return {states:seen.size,edges};
  }
  const baseline=explore("");if(baseline.reason)throw Error(JSON.stringify(baseline));
  const mutations={};
  for(const m of ["stale-generation","early-restart","reader-with-writer","writer-with-reader","suspend-with-loan","cancel-releases-early","finish-with-loan"]){const res=explore(m);if(!res.reason)throw Error("survived "+m);mutations[m]=res;}
  const path=[["enter",0,1],["read",0,1],["stop",0,0],["unwind",0,1],["restart",0,0],["enter",0,2],["write",0,2]];
  let s=start;for(const a of path){const [n,ok]=step(s,a,"");if(!ok)throw Error("positive drain rejected");s=n;}
  if(s.generation!==2||s.writer!==0)throw Error("restart witness missing");
  return {baseline,mutations,positive:true};
}
console.log('ACTOR_STATE_DRAIN_MODEL_PASS HOST_ONLY',JSON.stringify(verifyDrain()));
