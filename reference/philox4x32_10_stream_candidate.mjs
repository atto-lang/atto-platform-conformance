// Deterministic simulation only. Not a secure RNG or Atto guest. Candidate layout: counter low 64 bits, domain high 64 bits, little-word order. Known-answer source: https://github.com/DEShawResearch/random123/blob/main/tests/kat_vectors
function testPhiloxReference() {
  const assert=(b,m)=>{if(!b)throw Error(m)};
  const U=0xffffffff, MASK=0xffffffffn, MAX=(1n<<64n)-1n;
  const word=x=>Number.isInteger(x)&&x>=0&&x<=U;
  function mulBig(a,b){const p=BigInt(a)*BigInt(b);return [Number(p>>32n),Number(p&MASK)]}
  function mulLimb(a,b){
    const a0=a&65535,a1=a>>>16,b0=b&65535,b1=b>>>16;
    const lo=a0*b0,mid=a1*b0+a0*b1+Math.floor(lo/65536);
    return [(a1*b1+Math.floor(mid/65536))>>>0,((mid%65536)*65536+lo%65536)>>>0];
  }
  function block(c,k,mul=mulBig){
    assert(c.length===4&&k.length===2&&[...c,...k].every(word),'word domain');
    let [a,b,d,e]=c,[k0,k1]=k;
    for(let i=0;i<10;i++){
      const [h0,l0]=mul(0xd2511f53,a),[h1,l1]=mul(0xcd9e8d57,d);
      [a,b,d,e]=[(h1^b^k0)>>>0,l1,(h0^e^k1)>>>0,l0];
      k0=(k0+0x9e3779b9)>>>0;k1=(k1+0xbb67ae85)>>>0;
    }
    return [a,b,d,e];
  }
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const kats=[
    [[0,0,0,0],[0,0],[0x6627e8d5,0xe169c58d,0xbc57ac4c,0x9b00dbd8]],
    [[U,U,U,U],[U,U],[0x408f276d,0x41c83b0e,0xa20bc7c6,0x6d5451fd]]
  ];
  for(const [c,k,w] of kats)for(const mul of [mulBig,mulLimb])assert(eq(block(c,k,mul),w),'known answer');
  let seed=0x12345678;const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed};
  for(let i=0;i<10000;i++){const c=[rand(),rand(),rand(),rand()],k=[rand(),rand()];assert(eq(block(c,k),block(c,k,mulLimb)),'differential');}
  function stream(k,domain,start=0n){
    assert(k.length===2&&k.every(word)&&typeof domain==='bigint'&&domain>=0n&&domain<=MAX&&typeof start==='bigint'&&start>=0n&&start<=MAX,'stream admission');
    k=[...k];let counter=start,buffer=[],cursor=0;
    const halves=x=>[Number(x&MASK),Number(x>>32n)];
    return {next(){
      if(cursor===buffer.length){
        if(counter>MAX)throw RangeError('counter exhausted');
        buffer=block([...halves(counter),...halves(domain)],k);cursor=0;counter++;
      }
      return buffer[cursor++];
    }};
  }
  const a=stream([0,0],0n),b=stream([0,0],0n),other=stream([0,0],1n);
  for(let i=0;i<64;i++)assert(a.next()===b.next(),'replay');
  assert(eq(Array.from({length:4},()=>other.next()),block([0,0,1,0],[0,0])),'domain layout');
  const cross=stream([0,0],0n,0xffffffffn);
  assert(eq(Array.from({length:8},()=>cross.next()),[...block([U,0,0,0],[0,0]),...block([0,1,0,0],[0,0])]),'carry');
  const last=stream([0,0],MAX,MAX);
  assert(eq(Array.from({length:4},()=>last.next()),block([U,U,U,U],[0,0])),'final block');
  for(let i=0;i<2;i++){let rejected=false;try{last.next()}catch(e){rejected=e instanceof RangeError}assert(rejected,'exhaustion');}
  const input=[0,0],copied=stream(input,0n);input[0]=1;assert(copied.next()===kats[0][2][0],'defensive key copy');
  let invalid=0;for(const args of [[[0,0],-1n],[[0,0],MAX+1n],[[0,0],0n,MAX+1n],[[0,-1],0n]]){try{stream(...args)}catch{invalid++}}assert(invalid===4,'invalid inputs');
  return {scope:'HOST_ONLY_DETERMINISTIC_PHILOX4X32_10_CANDIDATE',knownAnswers:2,arithmeticImplementations:2,differentialBlocks:10000,replayWords:64,invalidControls:invalid,carry:true,finalBlock:true,exhaustion:true};
}
console.log(JSON.stringify(testPhiloxReference()));
