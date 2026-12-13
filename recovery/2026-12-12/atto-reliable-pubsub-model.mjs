// Bounded reference model for Atto RELIABLE publication, not implementation proof.
// One publication, three subscribers; each slot reserves capacity independently.
// The payload refcount includes the publisher hold and each retained delivery.
// Cleanup ownership transfers atomically at channel handoff (a design obligation).
// No liveness, JVM memory-model, allocation failure, or cross-publication proof.
import assert from 'node:assert/strict';
const LIVE = new Set(['retained','pending','buffered']);
const RESERVED = new Set(['reserved',...LIVE]);
const copy = s => ({...s, deliveries: s.deliveries.map(d => ({...d}))});
function invariant(s) {
  const expectedRefs = Number(s.publisherHold) + s.deliveries.filter(d=>LIVE.has(d.phase)).length;
  if (s.refs !== expectedRefs) return `payload refs: actual ${s.refs}, expected ${expectedRefs}`;
  for (const [i,d] of s.deliveries.entries()) {
    if (d.slot !== Number(RESERVED.has(d.phase))) return `subscriber ${i} capacity mismatch`;
    if (d.phase === 'buffered' && !d.admitted) return `subscriber ${i} buffered without admission`;
    if (d.admitted && ['new','reserved','retained'].includes(d.phase)) return `subscriber ${i} admission erased`;
  }
  if (s.complete && s.publisherHold) return 'completed publication still owns publisher hold';
  return null;
}
function transitions(s, mode) {
  const out=[];
  const emit=(label, f)=>{const t=copy(s);f(t);out.push([label,t]);};
  const change=(i,label,f)=>emit(`${i}:${label}`,t=>f(t.deliveries[i],t));
  for (let i=0;i<s.deliveries.length;i++) {
    const d=s.deliveries[i];
    if(!d.closed) change(i,'close',x=>{x.closed=true;});
    if(!s.complete && !s.failed && !d.closed && d.phase==='new') change(i,'reserve',x=>{x.phase='reserved';x.slot++;});
    if(d.phase==='reserved') {
      if(!s.failed && !d.closed && !s.complete) change(i,'retain',(x,t)=>{x.phase='retained';t.refs++;});
      change(i,'abort reservation',(x,t)=>{x.phase='retired';x.slot--;t.failed=true;});
    }
    if(d.phase==='retained') {
      if(!s.failed&&!d.closed&&!s.complete) for(const phase of ['pending','buffered']) change(i,`handoff ${phase}`,x=>{x.phase=phase;x.admitted=true;x.report='unreported';});
      change(i,'abort before handoff',(x,t)=>{x.phase='retired';x.slot--;t.refs--;t.failed=true;});
    }
    if(d.report==='unreported') {
      change(i,'report success',x=>{x.report='reported';});
      change(i,'report throws after handoff',(x,t)=>{
        x.report='fault';t.failed=true;
        if(mode==='publisher-releases-after-handoff'&&LIVE.has(x.phase)){x.slot--;t.refs--;}
      });
    }
    if(d.phase==='pending') {
      if(!d.closed) change(i,'channel commits pending write',x=>{x.phase='buffered';});
      change(i,'cancel/fail pending write',(x,t)=>{
        x.phase='retired';x.slot--;if(mode!=='lost-pending-cleanup')t.refs--;
      });
    }
    if(d.phase==='buffered') {
      change(i,d.closed?'drain on close':'consume buffered delivery',(x,t)=>{
        x.phase='retired';x.slot--;t.refs--;
        if(mode==='double-cleanup')t.refs--;
      });
      if(s.failed && mode==='false-rollback') change(i,'erase already admitted buffered delivery',x=>{x.admitted=false;});
    }
  }
  if(!s.complete && s.deliveries.every(d=>!['reserved','retained'].includes(d.phase) && d.report!=='unreported') && (s.failed || s.deliveries.every(d=>d.admitted||d.closed))) {
    emit('publisher finishes and releases own hold',t=>{t.complete=true;t.publisherHold=false;t.refs--;});
  }
  return out;
}
function explore(n,mode) {
  const initial={publisherHold:true,refs:1,failed:false,complete:false,deliveries:Array.from({length:n},()=>({phase:'new',closed:false,admitted:false,report:'none',slot:0}))};
  const states=[{s:initial,parent:-1,label:'initial'}],seen=new Set([JSON.stringify(initial)]);
  let edges=0, terminal=0;
  for(let i=0;i<states.length;i++) {
    const {s}=states[i];const violation=invariant(s);
    if(violation){const trace=[];for(let j=i;j>=0;j=states[j].parent)trace.push(states[j].label);return {mode,states:states.length,edges,violation,trace:trace.reverse()};}
    if(s.complete&&s.refs===0)terminal++;
    for(const [label,t] of transitions(s,mode)) {
      edges++;const k=JSON.stringify(t);if(seen.has(k))continue;seen.add(k);states.push({s:t,parent:i,label});
    }
  }
  return {mode,states:states.length,edges,terminal,violation:null};
}
const baseline=explore(3,'reference');assert.equal(baseline.violation,null);assert.ok(baseline.terminal>0);
const mutations=['publisher-releases-after-handoff','lost-pending-cleanup','double-cleanup','false-rollback'].map(mode=>explore(3,mode));
for(const m of mutations)assert.ok(m.violation,`undetected mutation: ${m.mode}`);
console.log(JSON.stringify({scope:'one publication, three subscribers; abstract reference model only',baseline,mutations},null,2));
