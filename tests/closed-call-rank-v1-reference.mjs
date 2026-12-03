// Abstract portable call-rank reference; no compiler execution.
function runReference(){
 const check=(x,m)=>{if(!x)throw Error(m)};
 function certificate(g){
  if(!Array.isArray(g)||g.length<1||g.length>100000)return null;
  const n=g.length,remaining=new Int32Array(n),rank=new Int32Array(n).fill(1),reverse=Array.from({length:n},()=>[]);
  for(let v=0;v<n;v++){if(!Array.isArray(g[v]))return null;remaining[v]=g[v].length;
    for(const w of g[v]){if(!Number.isInteger(w)||w<0||w>=n)return null;reverse[w].push(v);}}
  const queue=[];for(let v=0;v<n;v++)if(remaining[v]===0)queue.push(v);
  for(let i=0;i<queue.length;i++){const w=queue[i];for(const v of reverse[w]){rank[v]=Math.max(rank[v],1+rank[w]);if(--remaining[v]===0)queue.push(v);}}
  return queue.length===n?Array.from(rank):null;
 }
 function oracle(g){let n=g.length,cycle=false;function walk(v,seen){if(seen.has(v)){cycle=true;return 0;}const s=new Set(seen).add(v);let h=1;for(const w of g[v])h=Math.max(h,1+walk(w,s));return h;}let r=g.map((_,i)=>walk(i,new Set()));return cycle?null:r;}
 function validate(g,r,limit){
  if(!Number.isSafeInteger(limit)||limit<1||!Array.isArray(r)||r.length!==g.length||!r.every(x=>Number.isSafeInteger(x)&&x>=1&&x<=limit))return false;
  return g.every((edges,v)=>r[v]===1+edges.reduce((m,w)=>Math.max(m,r[w]),0));
 }
 let graphs=0,acyclic=0,cyclic=0,budgetChecks=0,mutants={allOne:0,ignoreUnreachable:0,omitPlusOne:0};
 for(let mask=0;mask<65536;mask++){
  const g=Array.from({length:4},(_,v)=>Array.from({length:4},(_,w)=>w).filter(w=>mask&(1<<(v*4+w))));
  const actual=certificate(g),expected=oracle(g);
  check(JSON.stringify(actual)===JSON.stringify(expected),"rank oracle mismatch");graphs++;
  if(actual){acyclic++;for(let limit=1;limit<=4;limit++){budgetChecks++;check(validate(g,actual,limit)===(Math.max(...expected)<=limit),"budget mismatch");}
   if(!validate(g,[1,1,1,1],4))mutants.allOne++;
   if(!validate(g,actual.map(x=>Math.max(1,x-1)),4))mutants.omitPlusOne++;
  } else {cyclic++;
   // Incorrect entry-only analysis accepts an isolated entry even if another function is recursive.
   if(g[0].length===0)mutants.ignoreUnreachable++;
  }
 }
 const chain=Array.from({length:100000},(_,i)=>i===99999?[]:[i+1]),r=certificate(chain);
 check(r[0]===100000&&r[99999]===1&&validate(chain,r,100000)&&!validate(chain,r,99999),"long-chain boundary");
 const duplicate=[[1,1],[]];check(JSON.stringify(certificate(duplicate))==="[2,1]","duplicate edges do not add depth");
 for(const invalid of [[[-1]],[[1]],[[0.5]],[[NaN]],[[Infinity]]])check(certificate(invalid)===null,"invalid edge");
 check(Object.values(mutants).every(x=>x>0),"mutation missed");
 return {graphs,acyclic,cyclic,budgetChecks,mutants,longChain:100000,invalidEdges:5};
}
console.log(JSON.stringify(runReference()));
