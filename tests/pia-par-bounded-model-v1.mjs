// Bounded reference checks only. No compiler, transport or physical GPU execution.
// Run: node tests/pia-par-bounded-model-v1.mjs
function checkModel(mutation = "") {
  const assert = (ok, why) => { if (!ok) throw Error(why); };
  const start = { epoch:0, sent:0, received:0, queue:0, outcome:0, reclaimed:0 };
  const seen = new Set(), work=[start]; let edges=0, full=0, stale=0, reset=0, success=0;
  while(work.length){
    const s=work.pop(), key=JSON.stringify(s);
    if(seen.has(key))continue; seen.add(key);
    assert(s.received<=s.sent && s.sent<=2,"sequence conservation");
    assert(s.queue>=0 && s.queue<=1,"credit bound");
    assert(s.sent===s.received+s.queue+s.reclaimed,"ownership conservation");
    assert(s.outcome!==1 || (s.received===2 && s.queue===0),"premature success");
    assert(s.outcome!==0 || s.reclaimed===0,"early reclamation");
    const add=(label,t)=>{
      edges++;
      if(label!=="restart") {
        assert(t.epoch===s.epoch,"unexpected epoch");
        assert(s.outcome===0 || t.outcome===s.outcome,"terminal overwrite");
        assert(t.received>=s.received && t.sent>=s.sent,"sequence rollback");
      }
      if(["full","stale","duplicate","wrong-role"].includes(label))assert(JSON.stringify(t)===key,"rejected action mutated state");
      work.push(t);
    };
    if(s.outcome===0 && s.sent<2){
      if(s.queue===0)add("send",{...s,sent:s.sent+1,queue:1});
      else {full++;add("full",mutation==="overcredit"?{...s,sent:s.sent+1,queue:2}:s);}
    }
    if(s.outcome===0 && s.queue===1)add("receive",{...s,received:s.received+1,queue:0});
    if(s.outcome===0 && s.received===2){success++;add("settle",{...s,outcome:1});}
    if(s.outcome===0)add("cancel",{...s,outcome:2});
    if(s.outcome===2 && s.queue===1)add("retire",{...s,queue:0,reclaimed:s.reclaimed+1});
    if(s.outcome!==0 && (s.queue===0 || mutation==="early-restart") && s.epoch===0){
      assert(s.queue===0,"restart with unretired authority");reset++;add("restart",{...start,epoch:1});
    }
    if(s.epoch===1){stale++;add("stale",mutation==="stale-advance"?{...s,received:s.received+1}:s);}
    if(s.received>0)add("duplicate",mutation==="duplicate-advance"?{...s,received:s.received+1}:s);
    add("wrong-role",s);
    if(s.outcome!==0 && mutation==="overwrite-terminal")add("bad-settle",{...s,outcome:s.outcome===1?2:1});
  }
  assert(full>0 && stale>0 && reset>0 && success>0,"vacuous controls");
  return {states:seen.size,edges,full,stale,reset,success};
}

function checkPartitions() {
  const assert=(b,m)=>{if(!b)throw Error(m);};let total=0,accepted=0,rejected=0;
  // Exhaustive finite domain: two contiguous write intervals, n <= 6.
  for(let n=0;n<=6;n++)for(let a=0;a<=n;a++)for(let b=a;b<=n;b++)for(let c=0;c<=n;c++)for(let d=c;d<=n;d++){
    const counts=Array(n).fill(0);for(let i=a;i<b;i++)counts[i]++;for(let i=c;i<d;i++)counts[i]++;
    const oracle=counts.every(x=>x===1);
    const disjoint=a===b||c===d||b<=c||d<=a;
    const candidate=disjoint&&(b-a)+(d-c)===n;
    assert(candidate===oracle,"interval certificate mismatch");total++;if(candidate)accepted++;else rejected++;
  }
  return {total,accepted,rejected};
}

function run(){
  const model=checkModel(), partitions=checkPartitions();
  const mutants=["overcredit","early-restart","stale-advance","duplicate-advance","overwrite-terminal"];
  for(const m of mutants){let rejected=false;try{checkModel(m);}catch{rejected=true;}if(!rejected)throw Error("surviving mutant: "+m);}
  return {model,partitions,mutantsRejected:mutants.length,kind:"bounded-host-model",guest:"NOT_EXECUTED",physicalGPU:"NOT_EXECUTED"};
}
console.log(JSON.stringify(run()));
