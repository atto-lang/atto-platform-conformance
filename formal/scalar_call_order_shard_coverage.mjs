// Finite receipt multiplicity model, not compiler or Actions qualification.
function verifyShardCoverage(){
 const shards=Array.from({length:8},(_,s)=>Array.from({length:6},(_,i)=>s*6+i));
 const exact=counts=>counts.every(x=>x===1);
 let cases=0,assertions=0,countOnlyMutants=0,omitOneMutants=0;
 for(let code=0;code<3**8;code++){
  let n=code;const counts=Array.from({length:8},()=>{const x=n%3;n=Math.floor(n/3);return x;});
  const visits=Array(48).fill(0);
  for(let s=0;s<8;s++)for(let k=0;k<counts[s];k++)for(const i of shards[s])visits[i]++;
  const independent=visits.every(x=>x===1);
  if(exact(counts)!==independent)throw Error("partition receipt mismatch");
  assertions++;
  if(visits.reduce((a,b)=>a+b,0)===48&&!independent)countOnlyMutants++;
  if(counts.slice(0,7).every(x=>x===1)&&!independent)omitOneMutants++;
  cases++;
 }
 if(!countOnlyMutants||!omitOneMutants)throw Error("mutation not detected");
 return {cases,assertions,countOnlyMutants,omitOneMutants};
}
console.log(JSON.stringify(verifyShardCoverage()));
