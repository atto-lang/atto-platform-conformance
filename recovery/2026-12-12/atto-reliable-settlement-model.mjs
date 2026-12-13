// Standalone executable reference model, NOT a production runtime or a Java proof.
// Run: node atto-reliable-settlement-model.mjs
// Assumptions: an atomic intent/claim fence, two-stage physical revocation,
// claimed writes may commit or fail, physical settlement eventually progresses
// only under an external fairness assumption. No channel implementation modeled.
import assert from 'node:assert/strict';
const terminal = x => ['admitted','revoked','failed'].includes(x);
const initial = n => ({children:Array(n).fill('pending'), intent:'none', receipt:null, notified:false, admitted:0, revoked:0});
function next(s, mutation) {
  const out=[];
  function add(label, f) {const t=structuredClone(s); f(t); out.push([label,t]);}
  const all=s.children.every(terminal);
  const count=s.children.filter(x=>x==='admitted').length;
  if(s.intent==='none' && !s.receipt) add('caller cancellation',t=>{t.intent='cancel';});
  for (const [i,c] of s.children.entries()) {
    const b=1<<i;
    if(c==='pending' && (s.intent==='none'||mutation==='late-claim')) add(`claim ${i}`,t=>{t.children[i]='claimed';});
    if(c==='pending' && s.intent!=='none') add(`begin revoke ${i}`,t=>{t.children[i]='revoking';});
    if(c==='revoking') add(`finish revoke ${i}`,t=>{t.children[i]='revoked';t.revoked|=b;});
    if(c==='claimed') {
      add(`commit ${i}`,t=>{t.children[i]='admitted';t.admitted|=b;});
      add(`fail ${i}`,t=>{t.children[i]='failed';if(t.intent==='none')t.intent='failure';});
    }
    if(mutation==='recall' && c==='admitted' && s.intent!=='none') add(`recall ${i}`,t=>{t.children[i]='revoked';t.revoked|=b;});
  }
  if(!s.receipt && (all || (mutation==='early-receipt' && s.intent!=='none'))) {
    add('publish receipt',t=>{const k=s.intent==='none'?'success':s.intent;t.receipt={kind:k,admitted:mutation==='wrong-count'&&k!=='success'?0:count};});
  }
  if(!s.notified && (s.receipt || (mutation==='early-notify' && s.intent!=='none'))) add('notify observer',t=>{t.notified=true;});
  return out;
}
function violation(s,t) {
  if(t.notified && !t.receipt) return 'notification before receipt';
  if(t.receipt && !t.children.every(terminal)) return 'receipt before all physical settlements';
  if(s.receipt && JSON.stringify(s.receipt)!==JSON.stringify(t.receipt)) return 'receipt changed';
  if(t.receipt && t.receipt.admitted!==t.children.filter(x=>x==='admitted').length) return 'incorrect committed admission count';
  if(t.receipt?.kind==='success' && t.children.some(x=>x!=='admitted')) return 'success without all commits';
  if(t.receipt && t.receipt.kind!==(t.intent==='none'?'success':t.intent)) return 'terminal intent changed';
  if(s.intent!=='none' && t.intent!==s.intent) return 'terminal intent changed';
  for(let i=0;i<s.children.length;i++){
    if(s.intent!=='none' && s.children[i]==='pending' && t.children[i]==='claimed') return 'new claim after terminal intent';
    if(s.children[i]==='admitted' && t.children[i]!=='admitted') return 'committed write recalled';
    if(terminal(s.children[i]) && s.children[i]!==t.children[i]) return 'settled child changed';
  }
  if(t.admitted&t.revoked) return 'admitted/revoked overlap';
  return null;
}
function explore(n,mutation='none'){
 const root=initial(n), key=JSON.stringify, queue=[{s:root,trace:[]}], seen=new Set([key(root)]);
 let edges=0, ends=0, partial=0, zero=0, full=0;
 for(let pos=0;pos<queue.length;pos++){
  const {s,trace}=queue[pos], children=next(s,mutation);
  if(!children.length){
   if(!s.receipt||!s.notified||!s.children.every(terminal)) return {violation:'nonterminal deadlock',trace};
   ends++;
   if(s.receipt.admitted===0)zero++;else if(s.receipt.admitted===n)full++;else partial++;
  }
  for(const [label,t] of children){
   edges++; const err=violation(s,t);
   if(err)return {violation:err,trace:[...trace,label],state:t};
   if(!seen.has(key(t))){seen.add(key(t));queue.push({s:t,trace:[...trace,label]});}
  }
 }
 return {states:seen.size,edges,terminalStates:ends,zeroAdmissions:zero,partialAdmissions:partial,fullAdmissions:full};
}
for(const n of [1,2,3,4]){const r=explore(n);assert.ok(!r.violation,JSON.stringify(r));assert.ok(r.zeroAdmissions>0&&r.fullAdmissions>0);if(n>1)assert.ok(r.partialAdmissions>0);console.log(`PASS n=${n}`,JSON.stringify(r));}
for(const [mutation,expected] of [['early-receipt','receipt before all physical settlements'],['late-claim','new claim after terminal intent'],['recall','committed write recalled'],['early-notify','notification before receipt'],['wrong-count','incorrect committed admission count']]){
 const r=explore(2,mutation);assert.equal(r.violation,expected);console.log(`MUTATION REJECTED ${mutation}: ${r.violation}; trace=${r.trace.join(' -> ')}`);
}
