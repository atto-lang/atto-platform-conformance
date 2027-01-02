// Usage: node bin/check-protocol-actors.mjs PROFILE CHECKOUT
// Run after mvn compile dependency:build-classpath -Dmdep.outputFile="$PWD/target/session-classpath".
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync, mkdtempSync, writeFileSync, rmSync, mkdirSync,
        statSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join, resolve, delimiter} from 'node:path';
import {fileURLToPath} from 'node:url';

export function validateCases(manifest, folder) {
  assert.equal(manifest.schema, 'atto.protocol-actors.v1');
  const rows = manifest.cases;
  assert.equal(rows.length, 61);
  const inventory = ['pass','reject'].flatMap(group =>
    readdirSync(join(folder,group)).map(name => group+'/'+name)).sort();
  assert.deepEqual(rows.map(r => r.file).sort(), inventory);
  assert.equal(new Set(inventory).size, 61);
  assert.equal(rows.filter(r => r.file.startsWith('pass/')).length, 7);
  return rows.map(row => {
    assert.match(row.file, /^(pass|reject)\/[a-z0-9_]+\.atto$/);
    const source = readFileSync(join(folder,row.file));
    assert.equal(createHash('sha256').update(source).digest('hex'), row.sha256, row.file);
    if (row.file.startsWith('reject/')) {
      assert.equal(typeof row.reject,'string');
      assert.ok(row.reject.length > 4 && row.reject !== 'E_PROTOCOL' && !row.stdout);
    } else {
      assert.equal(row.exit, 42);
      assert.ok(!row.reject && Array.isArray(row.stdout) && row.stdout.length > 0);
    }
    return {...row,source};
  });
}

function invoke(command,args,cwd) {
  const r = spawnSync(command,args,{cwd,encoding:'utf8',timeout:45000});
  if (r.error) throw r.error;
  assert.equal(r.signal,null);
  return r;
}

export function checkRejection(result,expected) {
  assert.equal(result.status,1,result.stderr);
  assert.equal(result.stdout,'');
  const diagnostic = result.stderr.trim();
  assert.match(diagnostic,/^(?:.*[\\/])?input\.atto:\d+:\d+: error: [^\n]+$/);
  const message = diagnostic.split(': error: ').slice(1).join(': error: ');
  if (expected.startsWith('E_')) {
    const code = expected.split(':')[0];
    assert.deepEqual([...new Set(message.match(/\bE_[A-Z0-9_]+\b/g) ?? [])],[code],diagnostic);
  }
  assert.ok(message.includes(expected),diagnostic);
}

export function checkGuest(result,row,engine) {
  assert.equal(result.status,row.exit,result.stderr);
  assert.equal(result.stdout,row.stdout.join('\n')+'\n');
  assert.equal(result.stderr,engine ? 'ATTO_ENGINE '+engine+'\n' : '');
}

function main(profile,root) {
  assert.ok(['java/frontend','graal/frontend','graal/truffle','java/jvm'].includes(profile));
  const checkout = resolve(root);
  const classes = join(checkout,'target/classes');
  const cp = classes + delimiter + readFileSync(join(checkout,'target/session-classpath'),'utf8').trim();
  const manifest = JSON.parse(readFileSync(new URL('../contracts/protocol-actors-v1.json',import.meta.url)));
  const rows = validateCases(manifest,join(checkout,'src/test/resources/protocol-actors-v1'));
  const hash = invoke('git',['rev-parse','HEAD'],checkout).stdout.trim();
  assert.match(hash,/^[0-9a-f]{40}$/);
  console.log('SOURCE',profile,hash);
  const temp = mkdtempSync(join(tmpdir(),'atto-protocol-'));
  const launcher = 'dev.oreslang.launcher.OresMain';
  const vm = ['-Djava.library.path='+join(checkout,'target/native'),
    '--enable-native-access=ALL-UNNAMED','--sun-misc-unsafe-memory-access=allow','-Dpolyglot.engine.WarnInterpreterOnly=false'];
  const truffle = profile === 'graal/truffle';
  const direct = profile === 'java/jvm';
  const front = profile.endsWith('/frontend');
  let passed=0, runs=0;
  try {
    if (truffle) {
      const probe = fileURLToPath(new URL('./protocol/InterpreterGuest.java', import.meta.url));
      const compiler = invoke('javac',['-proc:none','-cp',cp,'-d',temp,probe],temp);
      assert.equal(compiler.status,0,compiler.stderr);
    }
    for (const row of rows) {
      if (!front && row.reject) continue;
      const dir=mkdtempSync(join(temp,'case-'));
      const file=join(dir,'input.atto');
      writeFileSync(file,row.source);
      try {
        if (front) {
          const result=invoke('java',[...vm,'-cp',cp,launcher,'--check',file],dir);
          if (row.reject) checkRejection(result,row.reject);
          else {
            assert.equal(result.status,0,result.stderr);
            assert.equal(result.stdout+result.stderr,'');
          }
          assert.deepEqual(readdirSync(dir),['input.atto']);
        } else if (truffle) {
          for (const threads of [1,8]) {
            const result=invoke('java',[...vm,'-cp',temp+delimiter+cp,
              'InterpreterGuest','--threads='+threads,file],dir);
            checkGuest(result,row,'com.oracle.truffle.api.impl.DefaultTruffleRuntime');
            ++runs;
          }
        } else if (direct) {
          const out=join(dir,'generated');
          mkdirSync(out);
          const compiled=invoke('java',[...vm,'-cp',cp,
            'dev.oreslang.compiler.ActorProgramAotCli',file,out],dir);
          assert.equal(compiled.status,0,compiled.stderr);
          const entry=compiled.stdout.trim();
          assert.match(entry,/^dev\.oreslang\.generated\.[A-Za-z0-9_$.]+$/);
          assert.ok(statSync(join(out,entry.replaceAll('.','/')+'.class')).size>0);
          // No source and no Truffle dependencies on the direct runtime path.
          rmSync(file);
          const result=invoke('java',[...vm,'-cp',out+delimiter+classes,entry],dir);
          checkGuest(result,row,null);
          ++runs;
        }
        console.log('PASS',profile,row.file,row.sha256);
        ++passed;
      } catch (err) {
        console.error('FAIL',profile,row.file,err.message.slice(0,550));
      }
    }
    assert.equal(passed,front ? 61 : 7);
    assert.equal(runs,front ? 0 : truffle ? 14 : 7);
    console.log('VERIFIED',profile,'cases',passed,'guest_runs',runs);
  } finally { rmSync(temp,{recursive:true,force:true}); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(...process.argv.slice(2));
}
