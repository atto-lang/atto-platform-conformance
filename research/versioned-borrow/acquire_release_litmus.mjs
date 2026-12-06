// Abstract C++ acquire/release litmus. This is a model argument, not hardware execution.
// Thread R: load generation=0; store reader_pin=1 (release); re-load generation=0 (acquire).
// Thread W1 publishes generation=1 (release).
// Thread W2 loads generation=1 (acquire, synchronizes with W1); then loads reader_pin=0 (acquire).
// R's pin store has no happens-before edge to W2's pin load because R's generation
// validation read the old value and therefore does not synchronize with W1.
// C++ write-read coherence does not forbid W2 seeing the initial pin value.
// This would permit W2 to reuse a slot while R holds a validated old-generation guard.
function explore(){
 const events=["R.gen0","R.pin1","R.gen1","W1.gen1","W2.gen1","W2.pin0"];
 const edges=[["R.gen0","R.pin1"],["R.pin1","R.gen1"],["R.gen1","W1.gen1"],["W1.gen1","W2.gen1"],["W2.gen1","W2.pin0"]];
 function topo(prefix,left){if(!left.length)return [prefix];let out=[];for(const e of left){if(edges.filter(x=>x[1]===e).every(x=>prefix.includes(x[0]))){out.push(...topo([...prefix,e],left.filter(x=>x!==e)));}}return out;}
 const schedules=topo([],events);
 const weakAllowed=schedules.filter(x=>x.indexOf("R.pin1")<x.indexOf("W2.pin0")&&x.indexOf("R.gen1")<x.indexOf("W1.gen1"));
 // The reads-from constraints are encoded: R.gen1 observes initial (before W1.gen1);
 // W2.gen1 observes W1.gen1; W2.pin0 observes initial despite R.pin1 preceding it.
 if(!weakAllowed.length)throw Error("expected weak acquire/release candidate not found");
 const scAllowed=weakAllowed.filter(x=>x.indexOf("R.pin1")>x.indexOf("W2.pin0"));
 if(scAllowed.length)throw Error("unexpected SC candidate");
 return {topologicalSchedules:schedules.length,weakCandidate:weakAllowed[0],claim:"acquire/release does not by itself guarantee cross-object pin visibility; retain seq_cst pending a precise protocol proof"};
}
console.log(JSON.stringify(explore()));
