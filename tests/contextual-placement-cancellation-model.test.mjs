import test from 'node:test';
import assert from 'node:assert/strict';

// Finite reference model only: one reservation, one construction generation,
// three abstract owning fields, sequentially consistent transitions. A failed
// destructor consumes its cleanup ticket; failure is recorded, not retried.
// No liveness, native ABI, scheduler or implementation refinement claim.
function verify(mutant = '') {
  const initial = {phase:'reserved', acquired:0, pending:0, active:-1, finished:0, failed:0, cancelled:false};
  const work=[initial], seen=new Set([JSON.stringify(initial)]); let edges=0;
  function check(s) {
    if ((s.pending & s.finished) || (s.active>=0 && ((s.pending|s.finished)&(1<<s.active)))) throw Error('duplicate cleanup authority');
    const inFlight=s.active<0?0:1<<s.active;
    if ((s.pending|s.finished|inFlight)!==s.acquired) throw Error('ownership conservation');
    if (s.failed & ~s.finished) throw Error('failure accounting');
    if(s.phase==='live' && (s.acquired!==7 || s.finished || s.active>=0 || s.cancelled)) throw Error('invalid publication');
    if(s.phase==='retired' && (s.pending || s.active>=0 || s.failed || !s.cancelled)) throw Error('invalid retirement');
    if(s.phase==='quarantine' && (s.pending || s.active>=0 || !s.failed)) throw Error('invalid quarantine');
    if(s.phase==='reusable' && (s.pending || s.active>=0 || s.failed || s.cancelled)) throw Error('invalid reuse');
  }
  for(const s of work){
    check(s);
    function emit(change){const t={...s};change(t);check(t);edges++;const k=JSON.stringify(t);if(!seen.has(k)){seen.add(k);work.push(t);}}
    if(s.phase==='reserved') emit(t=>{t.phase='initializing';});
    if(s.phase==='initializing'){
      // Ordered acquisition of three distinct, abstract owning fields.
      for(let i=0;i<3;i++) if(!(s.acquired&(1<<i)) && s.acquired===(1<<i)-1){emit(t=>{t.acquired|=1<<i;t.pending|=1<<i;});break;}
      if(s.acquired===7 || mutant==='partial-publication')emit(t=>{t.phase='live';});
      emit(t=>{t.phase='cleaning';});
    }
    if(s.phase==='live')emit(t=>{t.phase='cleaning';});
    if(['reserved','initializing','live','cleaning'].includes(s.phase)&&!s.cancelled)emit(t=>{t.cancelled=true;t.phase='cleaning';});
    if(s.phase==='cleaning'){
      if(s.pending && (s.active<0 || mutant==='double-claim')){
        const i=31-Math.clz32(s.pending);
        emit(t=>{t.active=i;t.pending&=~(1<<i);});
      }
      if(s.active>=0)for(const fail of [false,true])emit(t=>{const bit=1<<t.active;t.finished|=bit;if(fail)t.failed|=bit;t.active=-1;});
      if((!s.pending && s.active<0) || mutant==='early-reclaim')
        emit(t=>{t.phase=t.failed&&mutant!=='ignore-failure'?'quarantine':t.cancelled?'retired':'reusable';});
    }
  }
  return {states:seen.size,edges};
}

test('cleanup tickets conserve owned fields across cancellation and destructor completion', () => {
  const result = verify();
  assert.ok(result.states > 0 && result.edges > 0);
  console.log('PLACEMENT_CANCELLATION_MODEL', JSON.stringify(result));
});
for (const [mutant, message] of [["partial-publication","invalid publication"],["double-claim","ownership conservation"],["early-reclaim","invalid reuse"],["ignore-failure","invalid reuse"]]) {
  test('negative control: ' + mutant, () => assert.throws(() => verify(mutant), {message: new RegExp(message)}));
}
