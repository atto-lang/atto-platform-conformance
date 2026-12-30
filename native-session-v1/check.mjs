// Linux host qualification for an explicit native profile, never for tenant VMs.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash, randomBytes} from 'node:crypto';

const [js,llvm,forge,abi,manager,c] = process.argv.slice(2).map(x=>resolve(x));
if (!manager) throw Error('Expected JS LLVM FORGE ABI MANAGER [C]');
const {lowerNativeMain} = await import(pathToFileURL(join(js,'src/compiler.mjs')));
const {compileNativeNodeMain,createNativeBudget} = await import(pathToFileURL(join(js,'src/native-host.node.mjs')));
const tmp = mkdtempSync(join(tmpdir(),'native-session-'));
const db = join(tmp,'db'), store = join(tmp,'store'), file = join(tmp,'main.atto');
const image = join(abi,'build/archive_store.so'), helper = join(abi,'build/pinned');
const manifest = join(tmp,'.atto.pkg.toml');
const pkg = 'archive_store', symbol = 'session_blocking';
const digest = createHash('sha256').update(readFileSync(image)).digest('hex');
const budget = createNativeBudget(1);
const grant = {profile:'regular',package:pkg,symbol,signature:'archive-session-v1',
  mode:'project',manager,helper,store,manifest,digest,workDir:db,budget};
const targets = [[llvm,'llvm','ll'],[forge,'forge','s']];
if (c) targets.push([c,'c','c']);
const cc = process.env.CC || 'cc';
function run(bin,args,input,deny=false,cwd=tmp) {
  const r = spawnSync(bin,args,{cwd,input,timeout:180000,maxBuffer:4000000});
  if (r.error) throw r.error;
  assert.equal(r.signal,null);
  if (deny) {
    assert.ok(r.status>0,bin+' unexpectedly accepted '+args.join(' '));
    assert.equal(r.stdout.length,0);
  } else assert.equal(r.status,0,bin+' '+args.join(' ')+' '+r.stderr);
  return r.stdout.toString();
}
const prefix='import store from "native:archive_store"; pub fnc main(Bytes payload): int { const NativeHandle<store.Archive> db = store.open_blocking(); ';
const append='const int row = db.append_blocking(payload); ';
const prep='const NativeHandle<store.Statement> stmt = db.prepare_verify_blocking(); ';
const verify='stmt.verify_blocking(row, payload)';
const guest = prefix+'defer db.close(); '+prep+'defer stmt.close(); '+append+
    'const int n = '+verify+'; return '+verify+'; }';
const again = prefix+append+prep+'stmt.close(); const other = db.prepare_verify_blocking(); return other.verify_blocking(row, payload); }';
const invalid = [
  guest.replace('defer stmt.close();','db.close();'),guest.replace('defer stmt.close();','stmt.close();'),
  guest.replace('defer stmt.close();','defer stmt.close(); stmt.close();'),
  guest.replace('store.Statement','store.Archive'),guest.replace('stmt =','db ='),
  guest.replace('row, payload','stmt, payload'),guest.replace('stmt.verify','other.verify'),
  guest.replace('return '+verify,'return stmt'),guest.replace('defer stmt.close();','spawn x.send(stmt);'),
  guest.replace('const int n', 'const int copy = stmt; const int n'),
  again.replace('return other.', 'return stmt.'),guest+' extra','// oreslang:checked-i64\n'+guest,
  guest.replaceAll('payload','susp'),guest.replace('archive_store','other'),
  prefix+Array.from({length:65},(_,i)=>append.replace('row','r'+i)).join('')+'return r0; }'
];
function compile([dir,label,ext],source) {
  const driver=join(dir,'driver'), emit=join(tmp,label+'.'+ext), obj=join(tmp,label+'.o');
  const args=['--native-session-v1','regular',pkg,symbol,digest,file];
  for (const bad of invalid) {
    writeFileSync(file,bad);
    run(driver,args,undefined,true);
  }
  writeFileSync(file,source);
  for (const [index,value] of [[1,'tenant'],[2,'bad'],[3,'bad'],[4,'bad']])
    run(driver,args.with(index,value),undefined,true);
  writeFileSync(emit,run(driver,args));
  if (ext==='ll') run(process.env.LLC||'llc',['-filetype=obj','-relocation-model=pic','-o',obj,emit]);
  else run(cc,['-c','-o',obj,emit]);
  const program=join(tmp,label);
  run(cc,[obj,join(tmp,'launch.o'),'-o',program]);
  return (input,deny=false,profile='regular',length=input.length) =>
    run(program,[profile,pkg,symbol,digest,manager,manifest,helper,store,String(length)],input,deny,db);
}

// Test actual emitted plans across the same exhaustive four-step lifetime
// corpus used by the JS compiler. Batch only the pure C++ parser, never execution.
function differential() {
  const sources=[];
  function walk(trace) {
    let child='unbound', body=prefix+append;
    for (const [i,op] of [...trace].entries()) {
      if (op==='P') child='stmt'+i;
      body+=({A:append.replace('row','r'+i),C:'db.close();',D:'defer db.close();',
        P:'const '+child+' = db.prepare_verify_blocking();',R:child+'.close();',
        S:'defer '+child+'.close();',V:'const int v'+i+' = '+child+'.verify_blocking(row,payload);'})[op];
    }
    sources.push(body+'return row; }');
    if(trace.length<4) for(const op of 'ACDPRSV') walk(trace+op);
  }
  walk('');
  const op=(key,index=0)=>key+String(index).padStart(2,'0');
  const expected=sources.map(source=>{
    let plan;
    try {plan=lowerNativeMain(source,grant);}
    catch(e){assert.match(e.message,/E_NATIVE_/); return '-';}
    return plan.steps.map(x=>{
      switch (x.op) {
        case 'append_blocking': return op('a');
        case 'prepare_verify_blocking': return op('p');
        case 'close': return op('c');
        case 'verify_blocking': return op(x.slot?'s':'v',x.row);
        default: throw Error(x.op);
      }
    }).join('')+op('r',plan.output);
  });
  assert.equal(sources.length,2801);
  assert.equal(expected.filter(x=>x!=='-').length,135);
  writeFileSync(join(tmp,'batch.cpp'),`#include "handle_plan.hpp"
#include <iostream>
int main(){std::string s,p; while(std::getline(std::cin,s))
 std::cout << (atto_native::handle_plan(s,p)?p:"-") << '\\n';}`);
  for (const dir of [llvm,forge]) {
    run(process.env.CXX||'c++',['-std=c++17','-I'+join(dir,'native-deps'),'batch.cpp','-o','batch']);
    const actual=run(join(tmp,'batch'),[],sources.join('\n')+'\n').trimEnd().split('\n');
    assert.equal(actual.length,expected.length);
    actual.forEach((x,i)=>assert.equal(x,expected[i],sources[i]));
  }
  console.log('2801 lifetime traces matched JS, LLVM and Forge plans (135 accepted)');
}
try {
  for (const dir of [db,store]) mkdirSync(dir,{mode:0o700});
  differential();
  run(cc,['-std=c17','-Wall','-Wextra','-Werror','-c',join(llvm,'native-deps/launch.c'),'-o','launch.o']);
  const base='schema_version="1"\n[project]\nroot="."\nname="test"\nversion="1"\n[entrypoints]\nmain="main.atto"\n';
  const declared=base+'[native]\narchive_store="'+digest+'"\n';
  writeFileSync(manifest,declared);
  writeFileSync(file,guest);
  run(manager,[manifest,'--profile','regular','--allow-native',pkg,digest,'--host',helper,store,'install',image]);
  for(const source of invalid) assert.throws(()=>lowerNativeMain(source,grant));
  assert.throws(()=>compileNativeNodeMain(guest,{...grant,profile:'tenant'}),/DENIED/);
  let rows=0;
  for(const source of [guest,again,prefix+append+'db.close(); return row; }']) {
    const programs=targets.map(target=>compile(target,source));
    const node=compileNativeNodeMain(source,grant);
    for(const invoke of programs) {
      invoke(Buffer.alloc(0),true,'tenant',1);
      invoke(Buffer.of(7),true,'regular',0);
      invoke(Buffer.of(7),true,'regular',2);
      invoke(Buffer.alloc(0),true,'regular',1048577);
    }
    if (!rows) {
      writeFileSync(manifest,base);
      for(const invoke of programs) invoke(Buffer.of(0),true);
      await assert.rejects(node.main(Buffer.of(0)));
      assert(!existsSync(join(db,'events.db')));
      writeFileSync(manifest,declared);
    }
    for(const data of [Buffer.alloc(0),Buffer.of(0,255,128),randomBytes(1048576)]) {
      for(const invoke of [...programs,async bytes=>String(await node.main(bytes))+'\n']) {
        const result=await invoke(data);
        rows++;
        assert.equal(result,String(source.includes('return row;')?rows:data.length)+'\n');
        const request=Buffer.alloc(8+data.length);
        request.writeBigInt64LE(BigInt(rows)); data.copy(request,8);
        assert.equal(run(helper,['regular',pkg,pkg,digest,store,'call-bytes','verify_bytes_blocking',String(request.length)],request,false,db),data.length+'\n');
      }
    }
  }
  console.log(rows+' committed rows independently reopened and verified across JS and '+targets.map(t=>t[1]).join(', '));
} finally {await budget.close();rmSync(tmp,{recursive:true,force:true});}

// Attach coverage only after successful execution. A missing target must
// never silently turn a filtered qualification into a family-wide pass.
const inventory=JSON.parse(readFileSync(new URL('./targets.json',import.meta.url)));
const measured=new Set(['atto-source.js',...targets.map(t=>'atto-source.'+t[1])]);
const names=new Set(inventory.map(t=>t.repository));
assert.equal(names.size,inventory.length);
for (const name of measured) assert(names.has(name));
const pending=inventory.filter(t=>!measured.has(t.repository)).map(t=>t.repository);
console.log(JSON.stringify({profile:'archive-session-v1',executed:[...measured],notExecuted:pending}));
if (process.env.ATTO_REQUIRE_ALL==='1' && pending.length) process.exitCode=1;
