import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {stage0_pilot} from './stage0-pilot.mjs';

// Host-only fake frontend; C++ compilation and native execution are real.
// This is deliberately not an Atto compiler and cannot qualify either backend.
test('Forge and Cranelift orchestration agree on eight synthetic rows',()=>{
  const root=mkdtempSync(join(tmpdir(),'atto-stage0-test-'));
  try{
    const launcher=join(root,'fake');
    writeFileSync(launcher,`#!/usr/bin/env node
const fs=require('node:fs');
const jit=process.argv[2]==='run';
const source=fs.readFileSync(process.argv[jit?3:2],'utf8');
const m=/return \\((\\d+) \\+ (\\d+)\\) \\* (\\d+);/.exec(source);
if(!m)process.exit(1);
const value=(Number(m[1])+Number(m[2]))*Number(m[3]);
if(jit)console.log(value);
else fs.writeFileSync(process.argv[4],'#include <cstdio>\\nint main(){std::printf("%d\\\\n",'+value+');}\\n');
`,{mode:0o700});
    const a=stage0_pilot('forge-scalar-aot',launcher,8,42,{cxx:'/usr/bin/c++',include:root});
    const b=stage0_pilot('cranelift-scalar-jit',launcher,8,42);
    const project=r=>r.results.map(({id,source_digest,expected,actual})=>({id,source_digest,expected,actual}));
    assert.deepEqual(project(a),project(b));
    assert.ok(a.results.every(r=>r.generated_cpp_digest&&r.emit_elapsed_ns>0&&r.link_elapsed_ns>0));
    assert.ok(b.results.every(r=>r.generated_cpp_digest===null&&r.emit_elapsed_ns===null&&r.link_elapsed_ns===null));
    assert.equal(a.compiler_parity,'not_verified');
  }finally{rmSync(root,{recursive:true,force:true});}
});
test('missing executable, no emitted artifact, invalid guest output and wrong mode fail closed',()=>{
  assert.throws(()=>stage0_pilot('cranelift-scalar-jit','/nonexistent/atto-stage0',1,42));
  assert.throws(()=>stage0_pilot('forge-scalar-aot','/bin/true',1,42,{cxx:'/usr/bin/c++',include:'/tmp'}));
  assert.throws(()=>stage0_pilot('cranelift-scalar-jit','/bin/true',1,42));
  assert.throws(()=>stage0_pilot('unknown','/bin/true',1,42));
});
