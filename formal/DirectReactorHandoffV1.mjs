// Direct worker-to-reactor handoff: bounded state exploration, no backend source.
// Run: node formal/DirectReactorHandoffV1.mjs
// Assumes atomic transitions, three slots, two reserved queue credits, two epochs per slot.
// No real scheduler refinement, weak memory, fairness, or timing guarantee.
function verify() {
  // Bounded explicit-state reference: three slots, two reservations, two generations each.
  // Transitions are atomic abstractions, not a weak-memory implementation.
  const fresh = () => ({g:0,p:"free",r:"none",debt:false,wakes:0});
  const key = s => JSON.stringify(s);
  const fail = msg => { throw new Error(msg); };
  const actions = ["admit","park","complete","cancel","ack","claim","finish","retire"];
  function step(s,i,a,g,mutant) {
    const t=s.map(x=>({...x})), x=t[i];
    if(a==="admit") {
      if(x.p==="free" && x.g<2 && (s.filter(z=>z.p!=="free").length<2 || mutant==="over-admission")) Object.assign(x,{g:x.g+1,p:"submitting",r:"none",debt:true,wakes:0});
      return t;
    }
    if(x.p==="free" || (g!==x.g && mutant!=="stale-event")) return t;
    if(a==="park" && x.p==="submitting") {
      x.p=x.r==="none"||mutant==="lost-early-wake"?"parked":"queued";
      if(x.p==="queued") x.wakes++;
    }
    if((a==="complete"||a==="cancel") && (x.p==="submitting"||x.p==="parked") && x.r==="none") {
      x.r=a==="complete"?"ready":"cancel";
      if(a==="complete") x.debt=false;
      if(x.p==="parked"||mutant==="enqueue-before-release") {x.p="queued";x.wakes++;}
    }
    if(a==="ack" && x.r==="cancel") x.debt=false;
    if(a==="claim" && x.p==="queued") x.p="running";
    if(a==="finish" && x.p==="running") x.p="done";
    if(a==="retire" && x.p==="done" && (!x.debt||mutant==="premature-retire")) {
      x.p="free"; x.r="none"; x.wakes=0;
    }
    return t;
  }
  function check(s,t,i,a,g) {
    const x=s[i], y=t[i];
    if(a!=="admit" && g!==x.g && key(s)!==key(t)) fail("stale generation changed state");
    if(x.p==="submitting" && a!=="park" && y.p==="queued") fail("published before submitting worker released");
    for(const z of t) {
      if(z.p==="free" && z.debt) fail("retired with physical debt");
      if(z.p==="parked" && z.r!=="none") fail("lost terminal wake");
      if(z.wakes>1) fail("duplicate wake");
      if(["queued","running","done"].includes(z.p) && (z.r==="none"||z.wakes!==1)) fail("unearned dispatch");
      if(z.r==="ready" && z.debt) fail("ready completion retained debt");
    }
    // One queue slot reserved per live operation; capacity equals admission bound.
    if(t.filter(z=>z.p!=="free").length>2) fail("reservation overflow");
    if(t.filter(z=>z.p==="queued").length>2) fail("queue overflow");
  }
  function explore(mutant) {
    const initial=[fresh(),fresh(),fresh()], todo=[initial], seen=new Set([key(initial)]);
    let edges=0;
    for(let n=0;n<todo.length;n++) {
      const s=todo[n];
      for(let i=0;i<3;i++) for(const a of actions) for(const g of [0,1,2,3]) {
        const t=step(s,i,a,g,mutant); edges++; check(s,t,i,a,g);
        if(!seen.has(key(t))) {seen.add(key(t));todo.push(t);}
      }
    }
    return {states:seen.size,edges};
  }
  const result=explore("");
  const controls={};
  const expected={
    "lost-early-wake":"lost terminal wake",
    "enqueue-before-release":"published before submitting worker released",
    "premature-retire":"retired with physical debt",
    "stale-event":"stale generation changed state",
    "over-admission":"reservation overflow"
  };
  if(result.states!==7839 || result.edges!==752544) fail("unexpected exploration census");
  for(const m of Object.keys(expected)) {
    let rejected=false;
    try {explore(m);} catch(e) {if(e.message!==expected[m]) fail("unexpected mutant failure: "+m+": "+e.message);rejected=true;controls[m]=e.message;}
    if(!rejected) fail("mutant survived: "+m);
  }
  return {...result,controls};
}
console.log(JSON.stringify(verify()));
