// Bounded reference model only; no compiler or guest execution.
function run() {
  const U=15, subset=(a,b)=>(a&~b)===0;
  let checks=0, mutants={union:0,widen:0,unify:0,parent:0,wrongOrigin:0};
  function require(ok,msg){checks++;if(!ok)throw Error(msg)}
  const sets=Array.from({length:16},(_,i)=>i);
  for(const a of sets)for(const b of sets)for(const r of sets){
    const expected=Array.from({length:4},(_,p)=>!(r&(1<<p))||!!((a&(1<<p))&&(b&(1<<p)))).every(Boolean);
    const accepted=subset(r,a&b);
    require(accepted===expected,"branch intersection");
    if(subset(r,a|b)&&!expected)mutants.union++;
    if(subset(r,a)&&!subset(r,b))mutants.wrongOrigin++;
    if(subset(b,a)&&subset(r,b))require(subset(r,a),"outlives transitivity");
    if(subset(a,b)&&!subset(b,a))mutants.widen++;
  }
  // Each invocation solves its own lifetime independently; a prior disjoint call cannot constrain the next.
  for(const a of sets)for(const b of sets)for(const useA of sets)for(const useB of sets){
    const separate=subset(useA,a)&&subset(useB,b);
    const independent=[useA,useB].every((u,i)=>subset(u,[a,b][i]));
    require(separate===independent,"fresh substitution");
    if(separate&&!subset(useA|useB,a&b))mutants.unify++;
  }
  // Two-stage exclusive reborrow abstraction: child-live subset of parent-live;
  // legal parent accesses exclude child live points. Not a full CFG/alias model.
  for(const p of sets)for(const c of sets)for(const access of sets){
    const allowed=subset(c,p)&&subset(access,p)&&!(access&c);
    const valid=Array.from({length:4},(_,i)=>{const bit=1<<i;return (!(c&bit)||!!(p&bit))&&(!(access&bit)||!!(p&bit)&&!(c&bit));}).every(Boolean);
    require(allowed===valid,"exclusive parent freezing");
    if(subset(c,p)&&subset(access,p)&&(access&c))mutants.parent++;
  }
  for(const k of Object.keys(mutants))require(mutants[k]>0,"no negative control "+k);
  return {points:4,checks,mutants};
}
console.log(JSON.stringify(run()));
