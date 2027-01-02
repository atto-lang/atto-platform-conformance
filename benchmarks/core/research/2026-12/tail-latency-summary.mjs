// Research prototype; NOT normative, measured performance, or guest evidence.
// Correctness-first nearest-rank latency summary for integer nanoseconds.
function test() {
  const assert=(v,m)=>{if(!v)throw Error(m)};
  const ps=[500,950,990,999];
  function summarize(samples){
    if(!Array.isArray(samples)||samples.length===0)throw Error("invalid sample array");
    const s=[];
    for(let i=0;i<samples.length;i++){
      if(!Object.hasOwn(samples,i)||typeof samples[i]!=="bigint"||samples[i]<0n)
        throw Error("invalid integer nanoseconds");
      s.push(samples[i]);
    }
    s.sort((a,b)=>a<b?-1:a>b?1:0);
    const rank=p=>Number((BigInt(p)*BigInt(s.length)+999n)/1000n-1n);
    return {count:s.length,min:s[0].toString(),p50:s[rank(500)].toString(),p95:s[rank(950)].toString(),p99:s[rank(990)].toString(),p999:s[rank(999)].toString(),max:s[s.length-1].toString(),p999_resolution:s.length>=1000?"at_least_1000_samples":"insufficient_rank_resolution"};
  }
  // Independent count-based oracle; avoid sharing the sorting/rank index.
  function oracle(samples,p){
    for(const x of [0n,1n,2n,3n]){
      const count=samples.filter(v=>v<=x).length;
      if(BigInt(count)*1000n>=BigInt(p)*BigInt(samples.length))return String(x);
    }
    throw Error("oracle domain");
  }
  let ordered=0,rankChecks=0,lengths=0,negative=0;
  for(let n=1;n<=1001;n++){
    const s=Array.from({length:n},(_,i)=>BigInt(n-i));
    const o=summarize(s);
    assert(o.p50===String(Math.ceil(n/2))&&o.p99===String(Math.ceil(99*n/100))&&o.p999===String(Math.ceil(999*n/1000)),"rank");
    assert(o.p999_resolution===(n>=1000?"at_least_1000_samples":"insufficient_rank_resolution"),"coverage");
    assert(s[0]===BigInt(n)&&s[n-1]===1n,"input mutated");
    lengths++;
  }
  for(let n=1;n<=7;n++){
    for(let enc=0;enc<4**n;enc++){
      let v=enc;const s=[];
      for(let i=0;i<n;i++){s.push(BigInt(v%4));v=Math.floor(v/4);}
      const o=summarize(s),saved=s.slice();
      for(const [i,k] of ["p50","p95","p99","p999"].entries()){
        assert(o[k]===oracle(s,ps[i]),"threshold mismatch");
        rankChecks++;
      }
      assert(s.every((x,i)=>x===saved[i]),"input mutated");
      ordered++;
    }
  }
  assert(summarize([1n,1n,100n]).p99==="100","tail");
  const huge=1n<<120n;
  assert(summarize([huge+2n,huge,huge+1n]).p50===String(huge+1n),"precision");
  const inherited=Array(1);Object.setPrototypeOf(inherited,{0:1n});
  for(const s of [[],[-1n],[NaN],[1],[undefined],Array(1),[1n,,2n],inherited,null]){
    let reject=false;try{summarize(s)}catch{reject=true}assert(reject,"invalid sample");negative++;
  }
  assert(ordered===21844&&rankChecks===87376,"case counts");
  return {lengths,ordered,rankChecks,negative,scope:"synthetic integer nanoseconds, not benchmark measurements or confidence intervals"};
}
console.log(JSON.stringify(test()));
