// Atto RELIABLE abstract ownership model: two publications, one shared
// subscriber, capacity 1 or 2. Unique non-reused tickets are assumed.
// Models an atomic handoff and ticket-checked settlement, not Java or native code.
// No proof of arbitrary concurrency, callback delivery, fairness, or liveness.
import assert from 'node:assert/strict';
const held = p => ['R','T','P','B'].includes(p);
const live = p => ['T','P','B'].includes(p);
function explore(capacity, mutant='reference') {
  const initial={closed:false,slots:Array(capacity).fill(-1),pubs:[0,1].map(()=>({phase:'N',slot:-1,hold:1,refs:1,report:'none',admitted:false}))};
  const states=[{s:initial,prev:-1,label:'initial'}], seen=new Set([JSON.stringify(initial)]);
  let transitions=0, terminal=0, staleReplays=0;
  function invalid(s) {
    const seenOwners=new Set();
    for (let k=0;k<s.slots.length;k++) {
      const owner=s.slots[k]; if(owner===-1) continue;
      if(seenOwners.has(owner))return 'duplicate capacity owner'; seenOwners.add(owner);
      const p=s.pubs[owner]; if(!held(p.phase)||p.slot!==k)return 'physical slot does not match live reservation';
    }
    for (let i=0;i<s.pubs.length;i++) {
      const p=s.pubs[i];
      if(p.refs!==p.hold+Number(live(p.phase)))return 'payload reference accounting';
      if(held(p.phase) && (p.slot<0||s.slots[p.slot]!==i))return 'reservation lost or stolen';
      if(!held(p.phase)&&seenOwners.has(i))return 'retired reservation still occupies capacity';
      if(['P','B'].includes(p.phase)&&!p.admitted)return 'admission erased after channel handoff';
      if(p.hold===0&&(['N','R','T'].includes(p.phase)||p.report==='unreported'))return 'publisher completed before its responsibility ended';
    }
    return null;
  }
  for(let cursor=0;cursor<states.length;cursor++) {
    const {s}=states[cursor], problem=invalid(s);
    if(problem){let trace=[];for(let j=cursor;j>=0;j=states[j].prev)trace.push(states[j].label);return {capacity,mutant,states:states.length,transitions,violation:problem,trace:trace.reverse()};}
    if(s.pubs.every(p=>p.hold===0&&p.refs===0)&&s.slots.every(x=>x===-1))terminal++;
    const emit=(label,fn)=>{const t=structuredClone(s);fn(t);transitions++;const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);states.push({s:t,prev:cursor,label});}};
    if(!s.closed)emit('close subscriber',t=>{t.closed=true;});
    for(let i=0;i<2;i++) {
      const p=s.pubs[i];const act=(name,fn)=>emit(`${i}:${name}`,(t)=>fn(t.pubs[i],t));
      const free=s.slots.indexOf(-1);
      const settle=(x,t)=>{if(t.slots[x.slot]===i)t.slots[x.slot]=-1;x.phase='F';x.refs--;};
      if(p.phase==='N') {
        if(!s.closed&&free!==-1)act('reserve free capacity',(x,t)=>{x.phase='R';x.slot=free;t.slots[free]=i;});
        if(s.closed)act('reject closed admission',x=>{x.phase='F';});
        if(mutant==='overbook'&&!s.closed&&free===-1)act('overwrite live slot',(x,t)=>{x.phase='R';x.slot=0;t.slots[0]=i;});
      }
      if(p.phase==='R') {
        if(!s.closed)act('retain payload',x=>{x.phase='T';x.refs++;});
        act('abort reservation',(x,t)=>{t.slots[x.slot]=-1;x.phase='F';});
      }
      if(p.phase==='T') {
        if(!s.closed)for(const phase of ['P','B'])act('handoff '+phase,x=>{x.phase=phase;x.admitted=true;x.report='unreported';});
        act('abort before handoff',settle);
      }
      if(p.report==='unreported') {
        act('report success',x=>{x.report='ok';});
        act('report failure after handoff',(x,t)=>{x.report='fault';if(mutant==='report-releases'&&live(x.phase)){x.refs--;t.slots[x.slot]=-1;}});
      }
      if(p.phase==='P') {
        if(!s.closed)act('pending commit',x=>{x.phase='B';});
        act('pending cancel',settle);
      }
      if(p.phase==='B')act(s.closed?'close drain':'consume',settle);
      if(p.hold&&['P','B','F'].includes(p.phase)&&p.report!=='unreported')act('publisher releases hold',x=>{x.hold=0;x.refs--;});
      if(p.phase==='F'&&p.admitted&&p.slot>=0) {
        // Callback from an already-settled delivery may arrive after slot reuse.
        const reused=s.slots[p.slot]!==-1&&s.slots[p.slot]!==i;
        if(reused)staleReplays++;
        act('replay retired ticket',(x,t)=>{
          if(mutant==='slot-only-callback'&&reused){const victim=t.slots[x.slot];t.slots[x.slot]=-1;t.pubs[victim].refs--;}
          if(mutant==='duplicate-release')x.refs--;
        });
      }
    }
  }
  return {capacity,mutant,states:states.length,transitions,terminal,staleReplays,violation:null};
}
const baselines=[1,2].map(c=>explore(c));
for(const r of baselines){assert.equal(r.violation,null);assert.ok(r.terminal>0);assert.ok(r.staleReplays>0);}
const mutations=['overbook','report-releases','slot-only-callback','duplicate-release'].map(m=>explore(1,m));
for(const r of mutations)assert.ok(r.violation,`undetected ${r.mutant}`);
console.log(JSON.stringify({scope:'two publications, one shared subscriber, capacities 1 and 2; unique tickets, atomic transitions; model only',baselines,mutations},null,2));
