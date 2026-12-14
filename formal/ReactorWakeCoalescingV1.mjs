// Bounded wake coalescing protocol; atomic SC abstraction, not a weak-memory proof.
// One producer, one reactor, capacity two, four descriptors, sticky signal.
// No wall-clock or fairness guarantee; assumes notification eventually completes.
function verifyWake() {
  const initial={published:0,consumed:0,p:"idle",r:"poll",armed:false,signal:false};
  const key=s=>JSON.stringify(s), cap=2,total=4;
  function explore(mutant=""){
    const todo=[initial], seen=new Set([key(initial)]);
    let edges=0, sleepStates=0, drained=0, coalesced=0;
    function push(s,n,action) {
      edges++;
      if(n.consumed>n.published || n.published-n.consumed>cap)throw Error("queue bound");
      if(n.r==="sleep" && n.published>n.consumed && !n.signal && n.p==="idle")throw Error("stranded work");
      const k=key(n);if(!seen.has(k)){seen.add(k);todo.push(n);}
    }
    for(let i=0;i<todo.length;i++){
      const s=todo[i], work=s.published>s.consumed;
      if(s.r==="sleep")sleepStates++;
      if(s.consumed===total && s.p==="idle")drained++;
      if(s.p==="idle"&&s.published<total&&s.published-s.consumed<cap)
        push(s,{...s,published:s.published+1,p:"notify"},"publish descriptor");
      if(s.p==="notify"){
        if(!s.armed)coalesced++;
        const send=s.armed && mutant!=="drop-armed-notification" && (mutant!=="nonsticky-notification"||s.r==="sleep");
        push(s,{...s,p:"idle",armed:false,signal:s.signal||send},"exchange armed and signal");
      }
      if(s.r==="poll"){
        if(s.signal)push(s,{...s,signal:false},"consume sticky signal");
        if(work)push(s,{...s,consumed:s.consumed+1},"drain descriptor");
        else push(s,{...s,r:"arm"},"observe empty");
      }
      if(s.r==="arm")push(s,{...s,r:"check",armed:true},"arm before recheck");
      if(s.r==="check"){
        if(work && mutant!=="skip-recheck")push(s,{...s,r:"poll",armed:false},"recheck found work");
        else push(s,{...s,r:"commit"},"recheck empty");
      }
      if(s.r==="commit")push(s,{...s,r:"sleep"},"enter wait");
      if(s.r==="sleep" && s.signal)push(s,{...s,r:"poll",armed:false,signal:false},"wake");
    }
    if(!sleepStates||!drained||!coalesced)throw Error("vacuous exploration");
    return {states:seen.size,edges,sleepStates,drained,coalesced};
  }
  const result=explore(),controls={};
  for(const m of ["skip-recheck","drop-armed-notification","nonsticky-notification"]){
    try {explore(m);} catch(e){if(e.message!=="stranded work")throw e;controls[m]=e.message;continue;}
    throw Error("mutant survived "+m);
  }
  return {...result,controls};
}
console.log(JSON.stringify(verifyWake()));
