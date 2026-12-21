// Finite reference semantics for one linear transaction and one Proxy request.
// Inputs are resolved closed-world graphs. No source-name authority inference.
const deny = (code, detail) => { throw Object.assign(new Error(code+' '+detail), {code}); };
const effects = new Set(['alloc','suspend','block','network','throw','panic','cancel']);
export function verifyEffects(functions) {
  const summaries = new Map(), callers = new Map(), queue = [];
  for (const {id,direct,ceiling,calls} of functions) {
    if (typeof id !== 'string' || !id || summaries.has(id) ||
        ![direct,ceiling,calls].every(Array.isArray)) deny('E_SIGNATURE',id);
    for (const effect of [...direct,...ceiling])
      if (!effects.has(effect)) deny('E_UNKNOWN_EFFECT',effect);
    summaries.set(id,new Set(direct));
    callers.set(id,new Set());
    for (const effect of new Set(direct)) queue.push([id,effect]);
  }
  for (const {id,calls} of functions) for (const target of calls) {
    if (!callers.has(target)) deny('E_UNKNOWN_CALL',target);
    callers.get(target).add(id);
  }
  // Each (function, effect) propagates at most once, including recursive SCCs.
  for (let i=0;i<queue.length;i++) {
    const [id,effect]=queue[i];
    for (const caller of callers.get(id)) if (!summaries.get(caller).has(effect)) {
      summaries.get(caller).add(effect);
      queue.push([caller,effect]);
    }
  }
  for (const {id,ceiling} of functions) for (const effect of summaries.get(id))
    if (!ceiling.includes(effect)) deny('E_EFFECT_CEILING',id+' '+effect);
  return summaries;
}

const transitions = new Map([
  ['read',['owned','owned']], ['borrow',['owned','loan']],
  ['release',['loan','owned']], ['move',['owned','moved']],
  ['commit',['owned','committed']], ['rollback',['owned','rolled_back']],
  ['send',['owned','pending']], ['ack',['pending','committed']],
  ['reject',['pending','owned']], ['timeout',['pending','pending']],
  ['recover',['pending','pending']]
]);
const exits = new Set(['return','error','cancel','panic']);
const terminal = new Set(['committed','rolled_back','moved']);
export function verifyDisposition(graph,functions) {
  const summaries=verifyEffects(functions);
  const work=[[0,'owned']], seen=new Set();
  if (!Array.isArray(graph) || !graph.length) deny('E_GRAPH','empty');
  for(let i=0;i<work.length;i++) {
    const [pc,state]=work[i], key=pc+'/'+state;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!Number.isSafeInteger(pc) || pc<0 || pc>=graph.length) deny('E_GRAPH',pc);
    const {op,next,callee,critical=false}=graph[pc];
    if (!Array.isArray(next) || typeof critical!=='boolean') deny('E_GRAPH',pc);
    if (exits.has(op)) {
      if (next.length) deny('E_GRAPH',pc);
      if (!terminal.has(state)) deny('E_LINEAR_EXIT',op+' '+state);
      continue;
    }
    let after=state;
    if (op==='call') {
      const summary=summaries.get(callee);
      if (!summary) deny('E_UNKNOWN_CALL',callee);
      if ((critical || state==='loan') && (summary.has('suspend') || summary.has('block')))
        deny('E_PARKING',callee);
      // Explicit successor order: normal, then throw, cancellation, panic if present.
      const count=1+['throw','cancel','panic'].filter(e=>summary.has(e)).length;
      if (next.length!==count) deny('E_MISSING_EDGE',pc);
    } else if (op==='branch') {
      if (next.length!==2) deny('E_GRAPH',pc);
    } else {
      const t=transitions.get(op);
      if (!t || t[0]!==state) deny('E_TYPESTATE',op+' '+state);
      if (next.length!==1) deny('E_GRAPH',pc);
      if (critical && ['send','recover'].includes(op)) deny('E_PARKING',op);
      after=t[1];
    }
    for (const target of next) work.push([target,after]);
  }
  return seen.size;
}

// Atomic abstract settlement. A timeout leaves the obligation outstanding.
// Recovery advances the fence, retaining the stable operation identity.
// The caller must have independently verified the durable decision.
export function openSession(actor,incarnation,operation,epoch) {
  const valid=x=>typeof x==='bigint' && x>=0n && x<1n<<64n;
  if (![actor,incarnation,operation,epoch].every(valid)) deny('E_ID','invalid');
  let pending=true;
  return Object.freeze({
    recover(next) {
      if (!pending || !valid(next) || next<=epoch) return false;
      epoch=next;
      return true;
    },
    settle(message) {
      // Snapshot external fields before inspecting live state.
      const {actor:a,incarnation:i,operation:o,epoch:e,decision}=message;
      if (!pending || a!==actor || i!==incarnation || o!==operation || e!==epoch ||
          !['commit','abort'].includes(decision)) return false;
      pending=false;
      return true;
    }
  });
}
