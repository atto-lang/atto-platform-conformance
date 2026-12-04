import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {compareObservation} from "./actor-loan-ticket-observation-v1.mjs";
const bytes=readFileSync(new URL("./actor-loan-ticket-observation-v1.json",import.meta.url));
const corpus=JSON.parse(bytes);
const identity={backend:"rs",source_head:"a".repeat(40),source_tree:"b".repeat(40),adapter_sha256:"c".repeat(64),fixture_sha256:createHash("sha256").update(bytes).digest("hex"),artifact_sha256:"d".repeat(64),toolchain:"synthetic-test-only"};
const receipt=()=>({schema:corpus.schema,scope:"UNAUTHENTICATED_OBSERVATIONS_ONLY",identity:structuredClone(identity),cases:structuredClone(corpus.cases)});
test("synthetic match cannot certify a compiler",()=>{
 assert.deepEqual(compareObservation(receipt(),identity,corpus),{status:"ABSTRACT_TRACE_MATCH_ONLY",cases:4,events:42,runtime_execution_authenticated:false,compiler_parity_certified:false});
});
test("every observed event rejects missing, flipped and substituted observations",()=>{
 let count=0;
 for(let i=0;i<corpus.cases.length;i++)for(let j=0;j<corpus.cases[i].events.length;j++){
  for(const mutate of [
   x=>{x.cases[i].events.splice(j,1)},
   x=>{const e=x.cases[i].events[j];e.accepted=!e.accepted},
   x=>{x.cases[i].events[j].state.gen+=1},
   x=>{x.cases[i].events[j].state.writes+=1},
   x=>{x.cases[i].events[j].state.held=[null,null,null]},
   x=>{x.cases[i].events[j].action.op="unknown"},
   x=>{x.cases[i].events[j].status="PASS"},
   x=>{delete x.cases[i].events[j].state.phase},
  ]){
   const x=receipt();mutate(x);assert.throws(()=>compareObservation(x,identity,corpus));count++;
  }
 }
 assert.equal(count,336);
});
test("independent identity, scope and order are mandatory",()=>{
 for(const field of Object.keys(identity)){
  const x=receipt();delete x.identity[field];assert.throws(()=>compareObservation(x,identity,corpus));
  const y=receipt();y.identity[field]="different";assert.throws(()=>compareObservation(y,identity,corpus));
 }
 for(const mutate of [
  x=>{x.scope="PASSED"},
  x=>{x.compiler_parity_certified=true},
  x=>{x.cases.reverse()},
  x=>{x.cases.pop()},
  x=>{x.cases[0].events.reverse()},
  x=>{x.cases[0].events.push(x.cases[0].events[0])},
  x=>{x.identity.source_tree="0".repeat(40)},
  x=>{x.identity.backend="unknown"},
 ]){
  const x=receipt();mutate(x);assert.throws(()=>compareObservation(x,identity,corpus));
 }
});
