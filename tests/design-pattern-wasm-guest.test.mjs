import test from 'node:test';
import assert from 'node:assert/strict';
import {executeGuest} from './design-pattern-wasm-guest.mjs';

// Hand-authored Wasm controls exercise the host harness, not an Atto compiler.
const name = s => [s.length,...Buffer.from(s)];
const section = (id, data) => [id,data.length,...data];
function guest({panic=0,main=true,global=true,foreign=false,trap=false}={}) {
  const code=[0,...(trap?[0x00]:[0x42,42]),0x0b];
  const exports=[...(main?[[...name('main'),0,foreign?1:0]]:[]),...(global?[[...name('panic_code'),3,0]]:[])];
  return Uint8Array.from([
    0,97,115,109,1,0,0,0,
    ...section(1,[1,0x60,0,1,0x7e]),
    ...(foreign?section(2,[1,...name('foreign'),...name('call'),0,0]):[]),
    ...section(3,[1,0]),
    ...section(6,[1,0x7f,0,0x41,panic,0x0b]),
    ...section(7,[exports.length,...exports.flat()]),
    ...section(10,[1,code.length,...code])
  ]);
}
test('scalar control returns real Wasm result',()=>assert.deepEqual(executeGuest(guest()),{value:'42',stdout:''}));
test('rejects malformed Wasm',()=>assert.throws(()=>executeGuest(Uint8Array.of(0)),/invalid Wasm/));
test('rejects oversized artifact before validation',()=>assert.throws(()=>executeGuest(new Uint8Array(16*1024*1024+1)),/too large/));
test('rejects ungranted host imports',()=>assert.throws(()=>executeGuest(guest({foreign:true})),/ungranted guest import/));
test('rejects missing main export',()=>assert.throws(()=>executeGuest(guest({main:false})),/guest main missing/));
test('rejects missing panic global',()=>assert.throws(()=>executeGuest(guest({global:false})),/guest panic global missing/));
test('rejects nonzero panic code',()=>assert.throws(()=>executeGuest(guest({panic:1})),/guest panic/));
test('rejects guest traps',()=>assert.throws(()=>executeGuest(guest({trap:true})),WebAssembly.RuntimeError));
