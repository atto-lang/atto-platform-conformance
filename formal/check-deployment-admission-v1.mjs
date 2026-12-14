// Solver replay: abstract obligations only, never guest or deployment evidence.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const input=readFileSync(new URL('./deployment-admission-v1.smt2',import.meta.url),'utf8');
const wanted=[...Array(5).fill('unsat'),...Array(5).fill('sat'),'unsat',...Array(5).fill('sat')];
const p=spawnSync(process.env.Z3 || 'z3',['-in','-smt2'],{input,encoding:'utf8',timeout:30000,maxBuffer:1048576});
assert.ifError(p.error);
assert.equal(p.signal,null);
assert.equal(p.status,0,p.stderr);
assert.equal(p.stderr,'');
assert.deepEqual(p.stdout.trim().split(/\r?\n/),wanted);
console.log(JSON.stringify({scope:'ABSTRACT_SMT_ONLY',obligations:6,nonvacuity:2,negative_controls:8}));
