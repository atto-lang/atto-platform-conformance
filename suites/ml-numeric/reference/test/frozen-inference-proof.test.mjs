// Exact host mathematical obligations, not evidence of compiled Atto guests.
import test from 'node:test';
import assert from 'node:assert/strict';

// Affine form [coefficient of x, coefficient of y, bias].
const hidden = [[3n,4n,1n],[-2n,1n,2n]];
const output = [[2n,7n,-1n],[-1n,5n,4n]];
const regionForms = [
  [[0n,0n,-1n],[0n,0n,4n]],
  [[6n,8n,1n],[-3n,-4n,3n]],
  [[-14n,7n,13n],[-10n,5n,14n]],
  [[-8n,15n,15n],[-13n,1n,13n]],
];
const compose = (mask, [a,b,c]) => hidden[0].map((x,i) =>
  ((mask & 1) ? a*x : 0n) + ((mask & 2) ? b*hidden[1][i] : 0n) + (i === 2 ? c : 0n));
const evaluate = ([a,b,c],x,y) => a*x+b*y+c;
const relu = x => x > 0n ? x : 0n;

test('symbolic affine identity in all four ReLU regions', () => {
  for(let mask=0;mask<4;mask++) assert.deepEqual(output.map(row=>compose(mask,row)),regionForms[mask]);
});

test('all signed int8 pairs satisfy the independent piecewise oracle', () => {
  let count=0; const regions=new Set();
  for(let x=-128n;x<=127n;x++) for(let y=-128n;y<=127n;y++) {
    const u=evaluate(hidden[0],x,y),v=evaluate(hidden[1],x,y);
    const mask=Number(u>0n)+2*Number(v>0n);
    const got=output.map(row=>evaluate(row,relu(u),relu(v)));
    assert.deepEqual(got,regionForms[mask].map(row=>evaluate(row,x,y)));
    regions.add(mask); count++;
  }
  assert.equal(count,65536);assert.equal(regions.size,4);
});

// Interval arithmetic over exact BigInt endpoints. All *intermediate* products
// and sums are checked, not merely the final result. This is a conservative
// bound for the fixed network on the full signed int32 input domain.
const i64Min=-(1n<<63n),i64Max=(1n<<63n)-1n;
function checked(lo,hi){assert.ok(lo<=hi&&lo>=i64Min&&hi<=i64Max);return [lo,hi];}
function plus(a,b){return checked(a[0]+b[0],a[1]+b[1]);}
function times(c,a){return c>=0n?checked(c*a[0],c*a[1]):checked(c*a[1],c*a[0]);}
function affineRange([a,b,c],x,y){return plus(plus(times(a,x),times(b,y)),checked(c,c));}
function reluRange(a){return checked(relu(a[0]),relu(a[1]));}

test('fixed coefficients cannot overflow signed i64 on signed int32 inputs',()=>{
  const input=checked(-(1n<<31n),(1n<<31n)-1n);
  const [a,b]=hidden.map(row=>reluRange(affineRange(row,input,input)));
  assert.deepEqual(a,[0n,15032385530n]);
  assert.deepEqual(b,[0n,6442450945n]);
  const bounds=output.map(row=>affineRange(row,a,b));
  assert.deepEqual(bounds,[[-1n,75161927674n],[-15032385526n,32212254729n]]);
  // A known overflowing product must not be accepted by the checker.
  assert.throws(()=>times(2n,checked(i64Max,i64Max)),assert.AssertionError);
});

// Single-channel, zero-padded 2D cross-correlation (CNN convention).
// The dense-map oracle independently scatters each input basis element into
// output coordinates. It is not a production convolution implementation.
const outSize=(n,k,s,p,d)=>Math.max(0,Math.floor((n+2*p-(d*(k-1)+1))/s)+1);
function gather(H,W,KH,KW,s,p,d,weights,input){
  const OH=outSize(H,KH,s,p,d),OW=outSize(W,KW,s,p,d),out=[];
  for(let y=0;y<OH;y++)for(let x=0;x<OW;x++){
    let acc=0n;
    for(let ky=0;ky<KH;ky++)for(let kx=0;kx<KW;kx++){
      const iy=y*s-p+ky*d,ix=x*s-p+kx*d;
      if(iy>=0&&iy<H&&ix>=0&&ix<W){
        const i=iy*W+ix,j=ky*KW+kx;
        assert.ok(i>=0&&i<input.length&&j>=0&&j<weights.length);
        acc+=input[i]*weights[j];
      }
    }
    out.push(acc);
  }
  return out;
}
function scatterMatrix(H,W,KH,KW,s,p,d,weights){
  const OH=outSize(H,KH,s,p,d),OW=outSize(W,KW,s,p,d);
  const matrix=Array.from({length:OH*OW},()=>Array(H*W).fill(0n));
  for(let iy=0;iy<H;iy++)for(let ix=0;ix<W;ix++)
    for(let ky=0;ky<KH;ky++)for(let kx=0;kx<KW;kx++){
      const dy=iy+p-ky*d,dx=ix+p-kx*d;
      if(dy<0||dx<0||dy%s||dx%s)continue;
      const y=dy/s,x=dx/s;
      if(y>=OH||x>=OW)continue;
      matrix[y*OW+x][iy*W+ix]+=weights[ky*KW+kx];
    }
  return matrix;
}

test('convolution and independently constructed dense map agree on every basis vector',()=>{
  let geometries=0,bases=0,empty=0;
  for(let H=1;H<=3;H++)for(let W=1;W<=3;W++)
    for(let KH=1;KH<=3;KH++)for(let KW=1;KW<=3;KW++)
      for(let s=1;s<=2;s++)for(let p=0;p<=1;p++)for(let d=1;d<=2;d++){
        const weights=Object.freeze(Array.from({length:KH*KW},(_,i)=>BigInt(i+1)*(i%2?-1n:1n)));
        const matrix=scatterMatrix(H,W,KH,KW,s,p,d,weights);
        if(!matrix.length)empty++;
        for(let j=0;j<H*W;j++){
          const basis=Object.freeze(Array.from({length:H*W},(_,i)=>i===j?1n:0n));
          assert.deepEqual(gather(H,W,KH,KW,s,p,d,weights,basis),matrix.map(row=>row[j]));
          bases++;
        }
        const input=Object.freeze(Array.from({length:H*W},(_,i)=>BigInt(i-3)));
        const expected=matrix.map(row=>row.reduce((sum,w,i)=>sum+w*input[i],0n));
        assert.deepEqual(gather(H,W,KH,KW,s,p,d,weights,input),expected);
        geometries++;
      }
  assert.equal(geometries,648);assert.equal(bases,2592);assert.ok(empty>0);
  console.log(`CONV2D_BASIS_HOST_ONLY geometries=${geometries} bases=${bases} empty=${empty}`);
});
