import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateSnapshot,runMutationControls} from '../lib/compiler-architecture-qualification-v1.mjs';
const base=JSON.parse(readFileSync(new URL('../contracts/compiler-architecture-qualification-v1.json',import.meta.url),'utf8'));
test('architecture snapshot tracks every workstream and listed repository without promotion',()=>assert.deepEqual(validateSnapshot(base),{"profiles":14,"workstreams":12,"cells":168,"unassessed":155,"outOfScope":13,"qualified":0}));
test('all 18 adversarial inventory and promotion mutations fail closed',()=>assert.equal(runMutationControls(base,validateSnapshot),18));
test('all local contract references exist',()=>{for(const w of base.workstreams)for(const ref of w.references)if(ref.startsWith('contracts/')) assert.ok(readFileSync(new URL('../'+ref,import.meta.url)).length>0,ref);});
