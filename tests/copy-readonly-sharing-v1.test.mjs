import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const m=JSON.parse(readFileSync('contracts/copy-readonly-sharing-v1.json','utf8'));
const files=new Map(m.fixtures.map(f=>[f.id,f]));
const source=f=>readFileSync(f.path,'utf8');
test('all eleven compiler repositories, no premature certification',()=>{
  assert.equal(m.backend_count,11);
  assert.deepEqual(m.backends.map(b=>b.repo.split('.').at(-1)).sort(),['atto','cranelift','forge','hdl','java','js','llvm','net','realtime','rs','wasm']);
  assert.equal(m.full_parity,false);
  for(const b of m.backends){assert.equal(b.guest_status,'NOT_EXECUTED');assert.equal(b.receipt,null);}
});
test('exact fixture registry and matched rejection controls',()=>{
  assert.equal(files.size,m.fixtures.length);
  assert.deepEqual(m.fixtures.map(f=>f.path.split('/').at(-1)).sort(),readdirSync('fixtures/copy-readonly-sharing-v1').sort());
  for(const f of m.fixtures){
    assert.equal(f.status,'NOT_EXECUTED');
    const s=source(f);
    assert.match(s,/copy! a;/);
    if(!f.expect.compile_reject){assert.ok(Number.isSafeInteger(f.expect.main_result));assert.match(s,/pub fnc main\(\): int/);assert.doesNotMatch(s,/stdio\./);continue;}
    const p=files.get(f.paired_positive);
    assert.ok(p&&Object.hasOwn(p.expect,'main_result'));
    const a=s.split('\n'),b=source(p).split('\n');
    assert.equal(a.length,b.length);
    assert.deepEqual(a.flatMap((line,i)=>line!==b[i]?[i+1]:[]),[f.diagnostic_line]);
    assert.equal(a[f.diagnostic_line-1].trim(),f.forbidden_statement);
    assert.match(f.expect.compile_reject,/^E_COPY_READONLY(?:_SLOT)?$/);
  }
});

test('separate replacement from loan recovery and cover additions symmetrically',()=>{
  for(const [id,owner,other] of [['replace-copy','b','a'],['replace-original','a','b']]){
    const s=source(files.get(id));
    assert.ok(s.includes(owner+'.scores = new Scores();'));
    assert.ok(s.includes(owner+'.scores.n = 22;'));
    assert.ok(!s.includes(other+'.scores.n ='));
    assert.equal(files.get(id).expect.main_result,42);
  }
  const fresh=source(files.get('fresh-map-entries'));
  for(const [root,key,foreign] of [['a','left','right'],['b','right','left']]){
    assert.equal(fresh.split(root+'["'+key+'"] =').length-1,2);
    assert.ok(fresh.includes(root+'.get("'+foreign+'").is_some()'));
    const reject=files.get('reject-shared-map-insert-'+root);
    assert.equal(reject.paired_positive,'shared-map-control');
    assert.equal(reject.forbidden_statement,root+'.scores["new"] = 99;');
  }
});

// Backend-independent bounded reference model, not compiler execution evidence.
// Three roots, one two-edge path per root, binary scalar values, writable slots,
// no cycles, fixed slots, external aliases, or live borrows. Drop represents
// a proven lexical release. Renumber reachable identities to explore a finite
// quotient without treating allocation IDs as semantic values. The oracle
// checks raw identity/noninterference before canonicalization.
function checkCopyGraphModel() {
  const check=(ok,message)=>{if(!ok)throw new Error(message)};
  const initial={roots:[{mid:0,own:0},null,null],mids:[0],leaves:[0]};
  const copy=s=>JSON.parse(JSON.stringify(s));
  function canonical(s){
    const mids=[],leaves=[],midMap=new Map(),leafMap=new Map();
    const roots=s.roots.map(r=>{
      if(!r)return null;
      if(!midMap.has(r.mid)){
        const oldLeaf=s.mids[r.mid];
        if(!leafMap.has(oldLeaf)){leafMap.set(oldLeaf,leaves.length);leaves.push(s.leaves[oldLeaf]);}
        midMap.set(r.mid,mids.length);mids.push(leafMap.get(oldLeaf));
      }
      return {mid:midMap.get(r.mid),own:r.own};
    });
    return {roots,mids,leaves};
  }
  const actions=[];
  for(let i=0;i<3;i++){
    for(const op of ["drop","detach","replaceLeaf","writeLeaf","writeRoot"])actions.push([op,i]);
    for(let j=0;j<3;j++)if(i!==j)for(const op of ["shallow","deep"])actions.push([op,i,j]);
  }
  function access(s,i){const r=s.roots[i];return r?{mid:r.mid,leaf:s.mids[r.mid],own:r.own,value:s.leaves[s.mids[r.mid]]}:null;}
  function step(s,[op,i,j],mutant=""){
    const r=s.roots[i];if(!r)return null;
    if((op==="shallow"||op==="deep")&&s.roots[j])return null;
    const mid=r.mid,leaf=s.mids[mid];
    const midOwners=s.roots.filter(x=>x&&x.mid===mid).length;
    const leafOwners=s.roots.filter(x=>x&&s.mids[x.mid]===leaf).length;
    if(op==="replaceLeaf"&&midOwners!==1&&mutant!=="shared-mid-write")return null;
    if(op==="writeLeaf"&&leafOwners!==1&&mutant!=="shared-leaf-write")return null;
    const t=copy(s);
    function fresh(value){const l=t.leaves.length;t.leaves.push(value);const m=t.mids.length;t.mids.push(l);return m;}
    switch(op){
      case "drop":t.roots[i]=null;break;
      case "shallow":t.roots[j]={...r};break;
      case "deep":t.roots[j]={mid:mutant==="deep-alias"?mid:fresh(t.leaves[leaf]),own:r.own};break;
      case "detach":t.roots[i].mid=fresh(0);break;
      case "replaceLeaf":t.mids[mid]=t.leaves.length;t.leaves.push(0);break;
      case "writeLeaf":t.leaves[leaf]=1-t.leaves[leaf];break;
      case "writeRoot":t.roots[i].own=1-r.own;break;
      default:throw Error("unknown operation");
    }
    return t;
  }
  function verify(s,a,t){
    const [op,i,j]=a,old=access(s,i);
    const peers=s.roots.map((_,k)=>k).filter(k=>k!==i&&s.roots[k]);
    const sharedMid=old&&peers.some(k=>access(s,k).mid===old.mid);
    const sharedLeaf=old&&peers.some(k=>access(s,k).leaf===old.leaf);
    const allowed=!!old&&(!["shallow","deep"].includes(op)||!s.roots[j])&&
      (op!=="replaceLeaf"||!sharedMid)&&(op!=="writeLeaf"||!sharedLeaf);
    check(!!t===allowed,`admission ${op} ${i}`);
    if(!t)return;
    for(const k of peers){
      const before=access(s,k),after=access(t,k);
      check(JSON.stringify(before)===JSON.stringify(after),`peer changed: ${op} ${i} ${k}`);
    }
    const after=access(t,i);
    if(op==="shallow"||op==="deep"){
      check(JSON.stringify(old)===JSON.stringify(after),"copy changed source");
      const dst=access(t,j);
      check(dst.own===old.own&&dst.value===old.value,"copy changed values");
      check(op==="shallow"?dst.mid===old.mid&&dst.leaf===old.leaf:dst.mid!==old.mid&&dst.leaf!==old.leaf,"copy identity");
      if(op==="deep")for(const k of [i,...peers]){
        const x=access(s,k);check(dst.mid!==x.mid&&dst.leaf!==x.leaf,"deep graph intersects prior roots");
      }
    }
    if(op==="detach")check(after.mid!==old.mid&&after.leaf!==old.leaf&&after.own===old.own&&after.value===0,"detach");
    if(op==="replaceLeaf")check(after.mid===old.mid&&after.leaf!==old.leaf&&after.own===old.own&&after.value===0,"replace leaf");
    if(op==="writeLeaf")check(after.value===1-old.value&&after.mid===old.mid&&after.leaf===old.leaf&&after.own===old.own,"leaf mutation");
    if(op==="writeRoot")check(after.own===1-old.own&&after.mid===old.mid&&after.leaf===old.leaf&&after.value===old.value,"root mutation");
    if(op==="drop")check(after===null,"drop");
  }
  const queue=[initial],seen=new Set([JSON.stringify(initial)]);
  let accepted=0,denied=0;
  const killed=new Set();
  for(let k=0;k<queue.length;k++){
    const s=queue[k];
    for(const a of actions){
      const t=step(s,a);
      verify(s,a,t);
      if(!t)denied++;else{
        accepted++;
        const n=canonical(t),key=JSON.stringify(n);
        if(!seen.has(key)){seen.add(key);queue.push(n);}
      }
      for(const mutant of ["shared-mid-write","shared-leaf-write","deep-alias"]){
        if(killed.has(mutant))continue;
        try{verify(s,a,step(s,a,mutant));}catch(e){killed.add(mutant);}
      }
    }
  }
  check(killed.size===3,"oracle did not detect every intentionally incorrect model");
  return {states:queue.length,accepted,denied,mutants:killed.size};
}

test('bounded copy graph ownership and mutation-sensitive invariants',()=>{
  assert.deepEqual(checkCopyGraphModel(),{"states":261,"accepted":3180,"denied":3867,"mutants":3});
});
