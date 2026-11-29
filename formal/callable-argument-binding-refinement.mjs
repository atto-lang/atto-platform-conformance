// Bounded ordered argument evaluation and permutation binding reference.
// No production compiler or effect system certification.
const report = (function checkArgumentBinding(){
 const perms=a=>a.length===0?[[]]:a.flatMap((v,i)=>perms(a.filter((_,j)=>i!==j)).map(p=>[v,...p]));
 const values=[-2,0,3,"trap"];
 const assignments=n=>n===0?[[]]:values.flatMap(v=>assignments(n-1).map(rest=>[v,...rest]));
 function reference(order,args){
  const slots=Array(order.length).fill(null),trace=[];
  for(let i=0;i<args.length;i++){trace.push(i);if(args[i]==="trap")return {trace,trap:i,slots:null};slots[order[i]]=args[i];}
  return {trace,trap:null,slots};
 }
 function lower(order,args,mut=""){
  const slots=Array(order.length).fill(null),trace=[],tmp=[];
  let indices=order.map((_,i)=>i);
  if(mut==="parameter-order")indices.sort((a,b)=>order[a]-order[b]);
  for(const i of indices){trace.push(i);if(args[i]==="trap"){
   if(mut==="continue-after-trap")continue;
   return {trace,trap:i,slots:null};
  }tmp[i]=args[i];if(mut==="double-evaluation")trace.push(i);}
  for(let i=0;i<order.length;i++)slots[mut==="positional-bind"?i:order[i]]=tmp[i];
  return {trace,trap:null,slots};
 }
 const mutations=new Map(["parameter-order","positional-bind","double-evaluation","continue-after-trap"].map(x=>[x,null]));
 let cases=0,successes=0,traps=0;const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 for(let n=0;n<=5;n++)for(const order of perms(Array.from({length:n},(_,i)=>i)))for(const args of assignments(n)){
  const expected=reference(order,args);if(!eq(expected,lower(order,args)))throw Error("refinement mismatch");
  cases++;if(expected.trap===null)successes++;else traps++;
  for(const [m,c] of mutations)if(c===null&&!eq(expected,lower(order,args,m)))mutations.set(m,{order,args,expected,actual:lower(order,args,m)});
 }
 if([...mutations.values()].some(c=>c===null))throw Error("undetected mutation");
 return {cases,successes,traps,mutations:[...mutations].map(([rule,counterexample])=>({rule,counterexample}))};
})();
console.log(JSON.stringify(report,null,2));
