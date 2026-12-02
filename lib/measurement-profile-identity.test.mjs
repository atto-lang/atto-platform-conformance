import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,readdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {expandQuantityCases,selectQuantityProfile} from "./verified-core-quantity-expansion.mjs";
const keys=["ATTO_VERIFIED_TYPED_BINDINGS","ATTO_VERIFIED_CANONICAL_MEASURE","ATTO_VERIFIED_SI_PREFIXES","ATTO_VERIFIED_IMPLICIT_MEASURE","ATTO_VERIFIED_IMPLICIT_REFINEMENTS","ATTO_VERIFIED_COMPOUND_DIMENSIONS","ATTO_VERIFIED_CAST_ASCRIPTION"];
test("profile input identity distinguishes explicit and implicit same-count corpora",()=>{
 const saved=keys.map(k=>process.env[k]);
 const work=mkdtempSync(join(tmpdir(),"measure-profile-"));
 try{
  for(const k of keys)delete process.env[k];
  process.env.ATTO_VERIFIED_TYPED_BINDINGS="1";
  const manifest={profile:"verified-core-quantities-v1"};
  const out=[];
  for(const profile of ["typed","prefixes","implicit"]){
    delete process.env.ATTO_VERIFIED_SI_PREFIXES;
    delete process.env.ATTO_VERIFIED_IMPLICIT_MEASURE;
    if(profile==="prefixes")process.env.ATTO_VERIFIED_SI_PREFIXES="1";
    if(profile==="implicit")process.env.ATTO_VERIFIED_IMPLICIT_MEASURE="1";
    const temp=mkdtempSync(join(work,profile+"-"));
    const {fixtures,cases}=expandQuantityCases("",temp,manifest);
    assert.equal(cases.length,36);
    const texts=cases.map(c=>readFileSync(join(fixtures,c.source),"utf8"));
    assert.equal(texts.some(x=>x.includes("define unit")),profile!=="implicit");
    out.push(texts);
  }
  assert.notDeepEqual(out[0],out[1]);
  assert.notDeepEqual(out[1],out[2]);
  process.env.ATTO_VERIFIED_SI_PREFIXES="1";
  assert.throws(()=>expandQuantityCases("",mkdtempSync(join(work,"invalid-")),manifest),/choose exactly one/);
 }finally{
  keys.forEach((k,i)=>saved[i]===undefined?delete process.env[k]:process.env[k]=saved[i]);
  rmSync(work,{recursive:true,force:true});
 }
});

test("all selector combinations choose the exact corpus or reject",()=>{
 const Q="verified-core-quantities-v1", R="verified-core-refinements-v1";
 const quantity=new Map([[0,"default"],[1,"typed"],[3,"canonical"],[5,"prefixes"],[9,"implicit"],[17,"aliases"],[32,"compound"],[33,"compound"],[64,"quantity-cast"]]);
 let accepted=0,rejected=0;
 for(const profile of [Q,R,"other",undefined])for(let mask=0;mask<128;mask++){
   const env=Object.fromEntries(keys.map((k,i)=>[k,mask & (1<<i)?"1":"0"]));
   const expected=profile===Q?quantity.get(mask):mask===0?"default":profile===R&&mask===64?"refinement-cast":undefined;
   if(expected===undefined){assert.throws(()=>selectQuantityProfile(profile,env));rejected++;}
   else{assert.equal(selectQuantityProfile(profile,env),expected);accepted++;}
 }
 assert.equal(accepted,13);
 assert.equal(rejected,499);
});
test("conflicting selections reject before touching fixture storage",()=>{
 const saved=keys.map(k=>process.env[k]);
 const work=mkdtempSync(join(tmpdir(),"measure-deny-"));
 try{
   keys.forEach(k=>delete process.env[k]);
   process.env.ATTO_VERIFIED_SI_PREFIXES="1";
   assert.throws(()=>expandQuantityCases("",work,{profile:"verified-core-quantities-v1"}),/requires typed bindings/);
   assert.deepEqual(readdirSync(work),[]);
   process.env.ATTO_VERIFIED_TYPED_BINDINGS="1";
   process.env.ATTO_VERIFIED_CAST_ASCRIPTION="1";
   assert.throws(()=>expandQuantityCases("",work,{profile:"verified-core-quantities-v1"}),/choose exactly one/);
   assert.deepEqual(readdirSync(work),[]);
 }finally{
   keys.forEach((k,i)=>saved[i]===undefined?delete process.env[k]:process.env[k]=saved[i]);
   rmSync(work,{recursive:true,force:true});
 }
});

test("restored alias and compound inputs are isolated and deterministic",()=>{
 const saved=keys.map(k=>process.env[k]);
 const work=mkdtempSync(join(tmpdir(),"measure-restored-"));
 try{
  for(const profile of ["aliases","compound"]){
   keys.forEach(k=>delete process.env[k]);
   if(profile==="aliases"){
     process.env.ATTO_VERIFIED_TYPED_BINDINGS="1";
     process.env.ATTO_VERIFIED_IMPLICIT_REFINEMENTS="1";
   }else process.env.ATTO_VERIFIED_COMPOUND_DIMENSIONS="1";
   const manifest={profile:"verified-core-quantities-v1",cases:[]};
   const a=expandQuantityCases("",mkdtempSync(join(work,"a-")),manifest);
   const b=expandQuantityCases("",mkdtempSync(join(work,"b-")),manifest);
   assert.equal(a.cases.length,36);
   assert.equal(new Set(a.cases.map(x=>x.source)).size,36);
   assert.deepEqual(a.cases,b.cases);
   for(const x of a.cases)assert.deepEqual(readFileSync(join(a.fixtures,x.source)),readFileSync(join(b.fixtures,x.source)));
   assert.equal(a.fixtures.split("/").at(-1),profile==="compound"?"compound-dimensions":"typed-bindings");
   if(profile==="compound"){
     process.env.ATTO_VERIFIED_TYPED_BINDINGS="1";
     const c=expandQuantityCases("",mkdtempSync(join(work,"c-")),manifest);
     assert.deepEqual(c.cases,a.cases);
     for(const x of a.cases)assert.deepEqual(readFileSync(join(c.fixtures,x.source)),readFileSync(join(a.fixtures,x.source)));
   }
  }
  keys.forEach(k=>delete process.env[k]);
  process.env.ATTO_VERIFIED_TYPED_BINDINGS="1";
  process.env.ATTO_VERIFIED_CANONICAL_MEASURE="1";
  const old=process.env.ATTO_CANONICAL_MEASURE_SOURCE;
  try{
    delete process.env.ATTO_CANONICAL_MEASURE_SOURCE;
    const empty=mkdtempSync(join(work,"missing-catalog-"));
    assert.throws(()=>expandQuantityCases("",empty,{profile:"verified-core-quantities-v1"}),/explicit canonical catalog path required/);
    assert.deepEqual(readdirSync(empty),[]);
  }finally{
    if(old===undefined)delete process.env.ATTO_CANONICAL_MEASURE_SOURCE;
    else process.env.ATTO_CANONICAL_MEASURE_SOURCE=old;
  }
 }finally{
  keys.forEach((k,i)=>saved[i]===undefined?delete process.env[k]:process.env[k]=saved[i]);
  rmSync(work,{recursive:true,force:true});
 }
});
