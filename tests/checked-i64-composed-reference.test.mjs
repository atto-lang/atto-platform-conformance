import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluateCheckedI64Outcome, evaluateCheckedI64Json, renderCheckedI64GuestSource} from '../src/checked-i64-oracle.mjs';

const lo=-(1n<<63n), hi=(1n<<63n)-1n;
const ops=['add','sub','mul','neg','div_trunc','rem'];
const lit=x=>({op:'literal',value:String(x)});
const op=(name,...args)=>({op:name,args});
const edges=[lo,lo+1n,-3037000500n,-2n,-1n,0n,1n,2n,3037000500n,hi-1n,hi];
const abs=x=>x<0n?-x:x;
// Independent unsigned restoring division; do not use host quotient/remainder.
function quotient(a,b) {
  let q=0n,r=0n;const d=abs(b),x=abs(a);
  for(let i=63n;i>=0n;i--){r=(r<<1n)|((x>>i)&1n);if(r>=d){r-=d;q|=1n<<i;}}
  return (a<0n)!==(b<0n)?-q:q;
}
// Flatten the whole tree into postfix tokens. The first fault in this order
// is the recursive left-before-right evaluator's first arithmetic fault.
function reference(expr) {
  const work=[[expr,false]],tokens=[];
  while(work.length){const [n,visited]=work.pop();if(visited||n.op==='literal'){tokens.push(n);continue;}
    work.push([n,true]);for(let i=n.args.length-1;i>=0;i--)work.push([n.args[i],false]);}
  const stack=[];
  for(const n of tokens){let v;if(n.op==='literal')v=BigInt(n.value);else if(n.op==='neg')v=-stack.pop();else{
    const b=stack.pop(),a=stack.pop();
    if(n.op==='add')v=a+b;else if(n.op==='sub')v=a-b;else if(n.op==='mul')v=a*b;
    else {if(b===0n)return {status:'error',code:'division_by_zero'};const q=quotient(a,b);v=n.op==='rem'?a-q*b:q;}
  }if(v<lo||v>hi)return {status:'error',code:'integer_overflow'};stack.push(v);}
  assert.equal(stack.length,1);return {status:'ok',decimal:String(stack[0])};
}
function source(expr){if(expr.op==='literal')return expr.value;if(expr.op==='div_trunc')return null;
  const children=expr.args.map(source);if(children.includes(null))return null;
  return expr.op==='neg'?`(-${children[0]})`:`(${children[0]} ${ {add:'+',sub:'-',mul:'*',rem:'%'}[expr.op]} ${children[1]})`;}

test('composed checked-i64 outcomes and source profiles match independent reference',()=>{
  const specimens=[lit(0n),lit(1n),op('add',lit(hi),lit(1n)),op('div_trunc',lit(1n),lit(0n)),op('div_trunc',lit(lo),lit(-1n)),op('rem',lit(lo),lit(-1n))];
  const cases=[];for(const name of ops.filter(n=>n!=='neg'))for(const a of specimens)for(const b of specimens)cases.push(op(name,a,b));
  let state=0x6ad2b99c85f0d7e1n;function next(){state=BigInt.asUintN(64,state^(state<<13n));state=BigInt.asUintN(64,state^(state>>7n));state=BigInt.asUintN(64,state^(state<<17n));return state;}
  const pick=xs=>xs[Number(next()%BigInt(xs.length))];
  function tree(depth){if(!depth||next()%5n===0n)return lit(next()%5n===0n?BigInt.asIntN(64,next()):pick(edges));
    const name=pick(ops);return name==='neg'?op(name,tree(depth-1)):op(name,tree(depth-1),tree(depth-1));}
  for(let i=0;i<4096;i++)cases.push(tree(5));
  let ok=0,overflow=0,zero=0,rendered=0,abstract=0;
  for(const [i,e] of cases.entries()){
    const expected=reference(e),label=`case ${i}`;
    assert.deepEqual(evaluateCheckedI64Outcome(e),expected,label);
    if(expected.status==='ok'){ok++;assert.equal(String(evaluateCheckedI64Json(JSON.stringify(e))),expected.decimal,label);}
    else {if(expected.code==='integer_overflow')overflow++;else zero++;assert.throws(()=>evaluateCheckedI64Json(JSON.stringify(e)),{code:expected.code},label);}
    const s=source(e),body=s===null?null:`pub fnc main(): int { return ${s}; }\n`;
    assert.equal(renderCheckedI64GuestSource(e),body,label);
    assert.equal(renderCheckedI64GuestSource(e,'checked-i64-v1'),body===null?null:'// oreslang:checked-i64-v1\n'+body,label);
    if(s===null)abstract++;else rendered++;
  }
  assert.equal(cases.length,4276);assert.ok(ok&&overflow&&zero&&rendered&&abstract);
  console.log(JSON.stringify({cases:cases.length,ok,overflow,zero,rendered,abstract,checks:cases.length*4}));
});
