import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, rmSync, symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {javaLane, nominalLane, passed, receiptManifest, receipts, run} from './spin-matrix.mjs';

test('the CLI follows a symlinked parent directory instead of silently succeeding',()=>{
  const dir = mkdtempSync(join(tmpdir(),'spin-cli-'));
  try {
    symlinkSync(fileURLToPath(new URL('.',import.meta.url)),join(dir,'tools'),'dir');
    const result = spawnSync(process.execPath,
      [join(dir,'tools','spin-matrix.mjs'),dir,join(dir,'missing-config.json')],{encoding:'utf8'});
    assert.equal(result.status,1);
    assert.match(result.stderr,/ENOENT.*missing-config\.json/);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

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

test('native nominal probes use the matching compiler and tracked adapter',()=>{
  for (const [backend, binary, driver] of [
    ['llvm','atto-llvm','scripts/replay-native-nominal-source.py'],
    ['net','oresnet','verification/run-native-source.py'],
    ['cranelift','orescranelift','scripts/replay-cranelift-native.py']
  ]) {
    const origin = 'https://github.com/atto-lang/atto-source.'+backend+'.git';
    const probe = '/compiler/build/'+binary, adapter = '/compiler/'+driver;
    const lane = nominalLane(backend,origin,'/compiler',probe,adapter);
    assert.equal(lane.label,backend+'-nominal');
    assert.equal(lane.adapter,driver);
    assert.deepEqual(nominalLane(backend,origin,'/compiler',probe),lane);
    assert.throws(()=>nominalLane(backend,origin+'.other','/compiler',probe,adapter),/checkout/);
    assert.throws(()=>nominalLane(backend,origin,'/compiler','/compiler-copy/'+binary,adapter),/built/);
    assert.throws(()=>nominalLane(backend,origin,'/compiler',probe+'.other',adapter),/built/);
    assert.throws(()=>nominalLane(backend,origin,'/compiler',probe,'/other/'+driver),/adapter/);
  }
  assert.throws(()=>nominalLane('java','https://github.com/atto-lang/atto-source.java','/compiler','/compiler/atto-llvm'),/checkout/);
});

test('the Rust checker accepts the complete portable replay and rejects contradictory rows',()=>{
  const tests = spawnSync('cargo',['test','--locked','--manifest-path',receiptManifest],{encoding:'utf8'});
  assert.equal(tests.status,0,tests.stdout+tests.stderr);
  const execution = readFileSync(new URL('./spin-receipts/src/valid.txt',import.meta.url),'utf8');
  const sources = execution.split('\n').filter(line=>/^(CHECK|MODULE|LINKED CANDIDATE)/.test(line))
    .map(line=>line.split(': ')[1]);
  const probes = sources.filter(p=>!p.startsWith('src/') && p!=='examples/render_support/page.atto');
  const probe = ['CONTROL java',...probes.map(p=>'PROBE java '+p),
    'COMPILE_ONLY backend=java passed=6 failed=0 guest_execution=NOT_EXECUTED'].join('\n');
  const row = {backend:'java',spin:'spin-commit',compiler:'compiler-commit',adapter:'adapter-blob',
    router:'router-commit',router_baseline:'historical-compiler',
    router_guests:['tests/router_semantics.atto','tests/guest_a.atto'],sources,probe,execution};
  assert.deepEqual(receipts(row),{programs:2,modules:2,linked:4,router:2});
  assert.throws(()=>receipts({...row,router_guests:[...row.router_guests,'tests/guest_b.atto']}),/missing ROUTER/);
  assert.throws(()=>receipts({...row,router_guests:[...row.router_guests,'tests/guest_a.atto']}),/repeated router/);
  assert.throws(()=>receipts({...row,backend:'graal'}),/CONTROL/);
  assert.throws(()=>receipts({...row,execution:execution+'serial responses=8 receive_peak=2'}),/serial/);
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
