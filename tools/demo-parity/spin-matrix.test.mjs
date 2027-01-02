import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {inventory, javaLane, passed, receipts, run} from './spin-matrix.mjs';

test('the hosted runtime cannot supply the direct compiler result',()=>{
  const aot = {status:'PASSED_SUITE'}, graal = {status:'PASSED_HOSTED_SUITE'};
  const three = {llvm:aot,net:aot,cranelift:aot};
  const complete = {...three,java:aot,graal};
  assert.equal(passed(complete),true);
  for (const name of Object.keys(complete)) {
    const missing = {...complete};
    delete missing[name];
    assert.equal(passed(missing),false,name);
    assert.equal(passed({...complete,[name]:{status:'PARTIAL'}}),false,name);
  }
  assert.equal(passed({...three,java:aot,graal:aot}),false);
  assert.equal(passed({...three,java:graal,graal:aot}),false);
  assert.equal(passed({...three,graal}),false);
  assert.equal(passed({...three,java:graal}),false);
  assert.equal(passed({...three,java:{status:'FAILED'},graal}),false);
});
test('reject swapped checkouts, probes and adapters before launching a compiler',()=>{
  const direct = '/spin/scripts/adapters/java-native.sh';
  const hosted = '/spin/scripts/adapters/graal-guest.sh';
  const retired = '/spin/scripts/adapters/java-candidate.sh';
  const java = 'git@github.com:atto-lang/atto-source.java.git';
  const graal = 'https://github.com/atto-lang/atto-source.graal.git';
  assert.equal(javaLane('java',java,'/spin',direct,direct).mode,'direct-native-image');
  assert.equal(javaLane('graal',graal,'/spin',hosted,hosted).mode,'hosted-truffle');
  assert.equal(javaLane('java',java,'/spin',direct).repository,'atto-source.java');
  assert.throws(()=>javaLane('graal',graal,'/spin',retired,retired),/probe/);
  for (const [name,origin,correct,wrong,other] of [
    ['java',java,direct,hosted,graal],['graal',graal,hosted,direct,java]
  ]) {
    assert.throws(()=>javaLane(name,other,'/spin',correct,correct),/checkout/);
    assert.throws(()=>javaLane(name,origin+'.other','/spin',correct,correct),/checkout/);
    assert.throws(()=>javaLane(name,origin,'/spin',wrong,correct),/probe/);
    assert.throws(()=>javaLane(name,origin,'/spin',correct,wrong),/execution/);
  }
});

// Reduced receipt schema. The new actor-profile lines represent required
// future execution evidence, not an already-passing full guest run.
const lines = [
  "BOUNDED_HTML_TEXT_GUEST_PASS",
  "HTML_TEXT_GUEST_PASS=42",
  "{\"checks\": 151, \"functional_checks\": 126, \"raw_wire_checks\": 25, \"result\": \"PASS\"}",
  "{\"fixture\": \"profiled-concurrent-server.atto\", \"shared\": 16, \"isolated\": 16, \"accepted\": 33, \"completed\": 33, \"active\": 0, \"peak_active\": 12, \"routing_samples\": 32, \"result\": \"PASS\"}",
  "SPIN_DUAL_RENDER_GUEST_PASS shared=16 isolated=16 exact_pages=32",
  "SPIN_MIXED_GUEST_PASS shared=8 isolated=8",
  "serial responses=8 receive_peak=1",
  "concurrent responses=8 receive_peak=4",
  "pooled workers=4 responses=16",
  "SPIN_ACTOR_PROFILES_GUEST_PASS unary=8 serial=8 concurrent=8 pooled=16",
  "SPIN_LOCAL_CANDIDATE_TESTS_PASS programs=18 modules=6 linked_executed=4 linked_blocked_not_executed=0"
];
const expected = {programs:18, modules:6, linked:4};
test('requires every independent receipt',()=>{
  assert.equal(receipts(lines.join('\n'),expected),true);
  for (const i of lines.keys()) {
    assert.equal(receipts(lines.filter((_,j)=>i!==j).join('\n'),expected),false);
  }
});
test('rejects partial work, missing overlap, leaks and skipped guests',()=>{
  for (const [from,to] of [['"checks": 151','"checks": 144'],
    ['"functional_checks": 126','"functional_checks": 119'],['"raw_wire_checks": 25','"raw_wire_checks": 24'],
    ['"active": 0','"active": 1'],
    ['"peak_active": 12','"peak_active": 1'],['exact_pages=32','exact_pages=31'],
    ['linked_blocked_not_executed=0','linked_blocked_not_executed=1'],
    ['serial responses=8 receive_peak=1','serial responses=8 receive_peak=2'],
    ['concurrent responses=8 receive_peak=4','concurrent responses=8 receive_peak=1'],
    ['pooled workers=4 responses=16','pooled workers=5 responses=16']]) {
    assert.equal(receipts(lines.join('\n').replace(from,to),expected),false);
  }
});
test('requires the exact program and module counts of the checkout',()=>{
  const log = lines.join('\n');
  for (const [from,to] of [['programs=18','programs=1'],['programs=18','programs=17'],['modules=6','modules=1'],
    ['modules=6','modules=7']]) assert.equal(receipts(log.replace(from,to),expected),false);
  assert.equal(receipts(log,{...expected, programs:22}),false);
  assert.equal(receipts(log,{...expected, linked:3}),false);
});
test('counts sources in the classes the Spin script uses',()=>{
  assert.deepEqual(inventory(['src/http.atto','examples/render_support/page.atto','examples/mixed.atto',
    'tests/server.atto','tests/fixtures/html-text-width-v1.atto']),{programs:2, modules:2, linked:1});
});
test('a timeout keeps partial output and kills grandchildren in other process groups',async()=>{
  const dir = mkdtempSync(join(tmpdir(),'spin-matrix-'));
  try {
    const child = `import os,subprocess,sys
p = subprocess.Popen(['sleep','60'], preexec_fn=os.setpgrp)
open(sys.argv[1],'w').write(str(p.pid)); print('partial', flush=True); p.wait()`;
    const p = await run(dir,'python3',['-c',child,join(dir,'pid')],{},3000);
    assert.equal(p.exit,null);
    assert.match(p.error,/timed out/);
    assert.equal(p.stdout,'partial\n');
    const pid = readFileSync(join(dir,'pid'),'utf8');
    let state;
    for (let i=0;i<100;i++) {
      state = spawnSync('ps',['-o','stat=','-p',pid],{encoding:'utf8'}).stdout.trim();
      if (!state || state.startsWith('Z')) break;
      await new Promise(r=>setTimeout(r,50));
    }
    assert.ok(!state || state.startsWith('Z'),'grandchild still running');
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
test('limits output, reports exits and reports a missing command',async()=>{
  assert.match((await run('.','sh',['-c','yes'],{},30000,1<<16)).error,/output exceeded/);
  assert.deepEqual(await run('.','sh',['-c','echo a; echo b >&2; exit 3']),{exit:3, stdout:'a\n', stderr:'b\n'});
  assert.match((await run('.','/nonexistent/launcher',[])).error,/ENOENT/);
});
