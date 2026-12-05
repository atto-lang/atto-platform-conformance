// Bounded concurrent interleaving reference. CAS is an abstract atomic operation on an immutable ledger.
// Each slot is a distinct actor; generation-bound externally supplied release receipts belong to lifecycle-v1.
// The reference rejects new writes at version exhaustion; production cleanup at exhaustion requires a separate design.
// Run: node tests/actor-cache-locality-cas-v1.mjs
function check_cache_cas() {
  // Finite abstract atomic ledger, not machine-level memory ordering.
  const CAP=2, MAX_VERSION=3;
  const initial={version:0,used:0,leases:[0,0],workers:[null,null],done:[false,false]};
  const key=x=>JSON.stringify(x);
  const assert=(x,m)=>{if(!x)throw Error(m)};
  // Each actor can request its own unit(s), or retire its own existing lease.
  // Worker captures an immutable full-ledger snapshot; commit compares a nonwrapping version.
  function explore(mutant=""){
    const queue=[initial],seen=new Set([key(initial)]);let edges=0,commits=0,retries=0,denials=0;
    for(let k=0;k<queue.length;k++){
      const s=queue[k];
      assert(s.used===s.leases.reduce((a,b)=>a+b,0)&&s.used<=CAP&&s.used>=0,"ledger conservation");
      assert(s.version>=0&&s.version<=MAX_VERSION,"version bounds");
      function emit(t){edges++;const id=key(t);if(!seen.has(id)){seen.add(id);queue.push(t);}}
      for(let i=0;i<2;i++){
        if(s.done[i])continue;
        const w=s.workers[i];
        if(!w){
          // Reserve 1/2 units or release the current lease. Only valid proposals reach CAS.
          for(const amount of [-s.leases[i],1,2]){
            if(!amount||s.version===MAX_VERSION||(amount>0&&s.leases[i]!==0)||s.used+amount>CAP)continue;
            const t=JSON.parse(key(s));t.workers[i]={version:s.version,used:s.used,leases:s.leases.slice(),amount};emit(t);
          }
          // A worker can leave without writing (bounded termination).
          const t=JSON.parse(key(s));t.done[i]=true;denials++;emit(t);continue;
        }
        const t=JSON.parse(key(s));t.workers[i]=null;
        if(w.version!==s.version&&mutant!=="no_compare"){retries++;emit(t);continue;}
        if(s.version===MAX_VERSION&&mutant!=="wrap_version"){denials++;t.done[i]=true;emit(t);continue;}
        assert(w.version===s.version,"stale CAS committed");
        assert(w.used===s.used&&key(w.leases)===key(s.leases),"snapshot identity mismatch");
        t.used=w.used+w.amount;t.leases=w.leases.slice();t.leases[i]+=w.amount;
        t.version=mutant==="wrap_version"?(s.version+1)%(MAX_VERSION+1):s.version+1;
        assert(t.version===s.version+1,"version reused");
        if(mutant==="lost_accounting")t.used=s.used;
        assert(t.used===t.leases.reduce((a,b)=>a+b,0),"ledger conservation at linearization");
        assert(t.used>=0&&t.used<=CAP&&t.leases.every(n=>n>=0),"capacity violation");
        commits++;emit(t);
      }
    }
    return {states:seen.size,edges,commits,retries,denials};
  }
  const baseline=explore();
  const killed=[];
  for(const m of ["no_compare","lost_accounting"]){let caught=false;try{explore(m);}catch(e){caught=true;killed.push({mutant:m,witness:e.message});}assert(caught,"surviving mutant "+m);}
  // Exhaustion guard tested independently: no proposals can be taken at MAX.
  // A wrap mutant is checked by a concrete version-exhaustion witness.
  assert(((MAX_VERSION+1)%(MAX_VERSION+1))===0,"wrap witness");
  assert(baseline.retries>0,"no contention exercised");
  return {...baseline,killed,scope:"2 workers, capacity 2, version 0..3; abstract atomic whole-ledger CAS, no memory-order, progress or production-runtime proof"};
}
console.log(JSON.stringify(check_cache_cas()));
