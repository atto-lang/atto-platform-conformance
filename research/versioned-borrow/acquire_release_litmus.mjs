// Abstract weak-memory litmus, not a hardware test or a complete C++ model checker.
// Reader pins generation 0 and validates before writer 1 publishes generation 1.
// Writer 2 observes generation 1 through release/acquire, then scans a distinct pin atomic.
// Its acquire load may still read the initial pin value because no synchronizes-with edge
// carries the reader's pin store to writer 2. SC forbids that outcome by total ordering.
function weakLitmus(){
 const events=["R.gen0","R.pin=1","R.gen1","W1.gen=1","W2.gen=1","W2.pin=0"];
 const po=[["R.gen0","R.pin=1"],["R.pin=1","R.gen1"],["R.gen1","W1.gen=1"],["W1.gen=1","W2.gen=1"],["W2.gen=1","W2.pin=0"]];
 function topo(pre,left){if(!left.length)return [pre];let out=[];for(const e of left){if(po.filter(a=>a[1]===e).every(a=>pre.includes(a[0])))out.push(...topo([...pre,e],left.filter(x=>x!==e)));}return out;}
 const seqs=topo([],events);
 const weak=seqs.filter(s=>s.indexOf("R.pin=1")<s.indexOf("W2.pin=0"));
 const sc=weak.filter(s=>s.indexOf("W2.pin=0")<s.indexOf("R.pin=1"));
 if(!weak.length||sc.length)throw Error(JSON.stringify({weak,sc}));
 return {partialOrderSchedules:seqs.length,weakAcquireReleaseWitness:weak[0],sequentiallyConsistentWitnesses:sc.length,
  explanation:"A later acquire load may still read the initial value if it does not read-from the reader's release store. The unrelated generation synchronizes-with edge does not publish the reader's pin to writer 2."};
}
console.log(JSON.stringify(weakLitmus()));
