// Linux execution evidence for the closed Bytes -> Bytes profile only.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash, randomBytes} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {arch, tmpdir} from 'node:os';
import {isAbsolute, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const [root, manager] = process.argv.slice(2).map(x => resolve(x));
const {ATTO_TRUFFLE_CP: cp, NATIVE_IMAGE: imageTool} = process.env;
assert(root && manager && cp && cp.split(':').every(isAbsolute),
  'Expected sibling checkout directory, manager and absolute ATTO_TRUFFLE_CP');
if (imageTool) assert(isAbsolute(imageTool));
const machine = {x64:'x86_64', arm64:'aarch64'}[arch()];
assert(machine && process.platform === 'linux');
const here = fileURLToPath(new URL('.',import.meta.url));
const inventory = JSON.parse(readFileSync(join(here,'../native-session-v1/targets.json')));
const names = new Set(inventory.map(t => t.repository));
assert.equal(names.size,inventory.length);
assert(names.has('atto-source.graal') && names.has('atto-source.java'));
const src = (name,path) => join(root,'atto-source.'+name,path);
const abi = join(root,'atto-native-deps-abi.c');
const helper = join(abi,'build/pinned');
const {compileNativeNodeMain} = await import(pathToFileURL(src('js','src/native-host.node.mjs')));
const {lowerNativeMain} = await import(pathToFileURL(src('js','src/compiler.mjs')));
const tmp = mkdtempSync(join(tmpdir(),'atto-buffer-'));
const file = name => join(tmp,name);
const store = file('store'), manifest = file('.atto.pkg.toml'), lock = file('native.toml');
const source = file('main.atto'), marker = file('started'), sentinel = file('manager');
const empty = Buffer.alloc(0);
const java = process.env.JAVA || 'java';
const cc = process.env.CC || 'cc', cxx = process.env.CXX || 'c++';
const compiler = ['-m','jdk.compiler/com.sun.tools.javac.Main','-Xlint:all','-Werror','-proc:none'];
const shared = src('java','native-deps/buffer');
const direct = ['-cp',file('build'),'atto.buffer.EmitBuffer'];
const truffle = ['-Dtruffle.UseFallbackRuntime=true','-cp',file('truffle')+':'+cp,'atto.buffer.TruffleBuffer'];
const drivers = ['llvm'];
const cDriver = process.env.ATTO_C_DRIVER;
if (cDriver) {
  assert(isAbsolute(cDriver));
  drivers.push('c');
}
if (machine === 'x86_64') drivers.push('forge');
const builtIn = new Set(drivers);
const extensions = {llvm:'ll',c:'c',forge:'s',gcc:'c',zig:'zig',net:'cs',rs:'o',rust:'s',cranelift:'o'};
const external = new Map();
for (const name of ['gcc','zig','net','rs','rust','cranelift']) {
  const dir = process.env['ATTO_BUFFER_'+name.toUpperCase()];
  if (!dir) continue;
  assert(isAbsolute(dir),name+' needs an absolute host driver directory');
  external.set(name,dir);
  drivers.push(name);
}
const driver = name => name==='c' ? cDriver : external.has(name)
  ? join(external.get(name),'driver') : file(name);
const usesChecker = name => ['net','rs','rust','cranelift'].includes(name);
if (drivers.some(usesChecker)) assert(isAbsolute(process.env.ATTO_BUFFER_CHECKER || ''));

function link(name,exe,output) {
  const text = exe+'.'+extensions[name], obj = exe+'.o';
  assert(output.length>0,'empty compiler output from '+name);
  writeFileSync(text,output);
  if (name==='net') {
    run('/bin/sh',[join(external.get(name),'native-deps/link.sh'),text,exe,src('llvm','.')],empty,false,240000);
    return;
  }
  if (name==='llvm') run(process.env.LLC||'llc',['-filetype=obj','-relocation-model=pic','-o',obj,text]);
  else if (name==='zig') run(process.env.ZIG||'zig',['build-obj','-O','ReleaseSmall','-fPIC','-femit-bin='+obj,text]);
  else if (extensions[name]==='c') run(name==='gcc' ? process.env.GCC||'gcc' : cc,
    ['-std=c11','-Wall','-Wextra','-Werror','-fPIC','-c','-o',obj,text]);
  else if (extensions[name]==='s') run(cc,['-c','-o',obj,text]);
  run(cc,[obj,file('launch.o'),'-o',exe]);
}

function decode(frame) {
  assert(frame.length>=4 && frame.length<=1048580,'invalid frame size');
  assert.equal(frame.readUInt32LE(0),frame.length-4,'invalid frame length');
  return frame.subarray(4);
}

function run(exe,args,input=empty,deny=false,timeout=30000,env=process.env) {
  const r = spawnSync(exe,args,{input,cwd:tmp,env,timeout,maxBuffer:4194304,killSignal:'SIGKILL'});
  if (r.error) throw r.error;
  assert.equal(r.signal,null);
  if (deny) {
    assert(r.status>0,exe+' accepted '+args.join(' '));
    assert.equal(r.stdout.length,0,'published bytes on rejection');
  } else assert.equal(r.status,0,exe+' '+args.join(' ')+'\n'+r.stderr);
  return r;
}

function build() {
  mkdirSync(store,{mode:0o700});
  writeFileSync(sentinel,'#!/bin/sh\n: > started\nexit 1\n',{mode:0o700});
  run(sentinel,[],empty,true);
  assert(existsSync(marker));
  rmSync(marker);
  const flags = ['-Wall','-Wextra','-Werror'];
  run(cxx,['-std=c++17',...flags,'-shared','-fPIC','-I'+join(abi,'include'),
    join(here,'invert.cpp'),'-o',file('invert.so')]);
  run(cc,['-std=c17',...flags,'-c',src('llvm','native-deps/launch.c'),'-o',file('launch.o')]);
  for (const name of builtIn) {
    if (name==='c') continue;
    const args = name==='llvm'
      ? ['-std=c++17','-I'+src(name,'src/main/cpp'),src(name,'native-deps/driver-test.cpp')]
      : ['-std=c++20','-I'+src(name,'.'),src(name,'tests/native_dependency_driver.cpp')];
    run(cxx,[...args,...flags,'-o',file(name)]);
    run(cxx,[...args,...flags,'-DATTO_TENANT_ONLY','-o',file(name+'-tenant')]);
  }
  // Disjoint classpaths. Neither Java guest nor Truffle gets the other emitter.
  run(java,[...compiler,'-d',file('build'),join(shared,'BufferPlan.java'),join(shared,'EmitBuffer.java')]);
  run(java,[...compiler,'-cp',cp,'-d',file('truffle'),join(shared,'BufferPlan.java'),
    join(shared,'BufferHost.java'),src('graal','native-deps/buffer/TruffleBuffer.java')]);
}

const counts = new Map();
const identities = new Set();
const base = 'schema_version="1"\n[project]\nname="demo"\nversion="1"\nroot="."\n[entrypoints]\nmain="main.atto"\n';
function modulePin(pkg,symbol,fixture,image,expected) {
  const digest = createHash('sha256').update(readFileSync(image)).digest('hex');
  const pin = 'package="'+pkg+'"\nabi="1.2"\ntarget="linux-'+machine+'"\nsymbol="'+symbol+
    '"\nsignature="bytes->bytes"\nsha256="'+digest+'"\n';
  return {pkg,symbol,digest,fixture,image,expected,pin};
}

async function exercise({pkg,symbol,digest,fixture,image,expected,pin},other,declared,approved) {
  const code = readFileSync(join(here,fixture),'utf8');
  const grant = {profile:'regular',package:pkg,symbol,signature:'bytes->bytes',digest,
    manager,mode:'project',helper,manifest,store,nativeLock:lock,workDir:tmp};
  const lower = ['regular',pkg,symbol,digest,source];
  const runtime = ['regular',pkg,symbol,digest,manager,manifest,helper,store,lock,'0'];
  const args = a => ['--native-dep-v1',...a,'bytes->bytes'];
  const install = [manifest,'--profile','regular','--allow-native',pkg,digest,'--host',helper,store,
                   '--native-lock',lock,'install',image];
  writeFileSync(source,code);
  writeFileSync(manifest,declared);
  writeFileSync(lock,pin);
  run(manager,install,empty,true); // A single pin cannot approve a second declaration.
  writeFileSync(lock,approved);
  run(manager,install.with(2,'tenant'),empty,true);
  assert(!existsSync(join(store,digest)));
  run(manager,install);
  assert.deepEqual(lowerNativeMain(code,grant),{package:pkg,symbol,signature:'bytes->bytes'});
  assert.throws(()=>compileNativeNodeMain(code,{...grant,profile:'tenant'}),/E_NATIVE_DENIED/);
  for (const name of drivers) {
    if (builtIn.has(name) && name!=='c') run(file(name+'-tenant'),args(lower),empty,true);
    run(driver(name),args(lower).slice(0,-1),empty,true);
    run(driver(name),args(lower).with(-1,'bytes->i64'),empty,true);
  }
  if (pkg==='reverse') {
    const wrongChecker = file('wrong-checker');
    for (const name of drivers.filter(usesChecker)) {
      const attempt = path => run(driver(name),args(lower),empty,true,30000,
        {...process.env, ATTO_BUFFER_CHECKER:path});
      attempt('relative');
      const reply = 'bytes->bytes '+pkg+' '+symbol+' '+digest;
      for (const [text,status] of [[reply+'x',0],[reply.replace(pkg,'other'),0],[reply,1]]) {
        writeFileSync(wrongChecker,"#!/bin/sh\necho '"+text+"'\nexit "+status+"\n",{mode:0o700});
        attempt(wrongChecker);
      }
      run(driver(name),args(lower.with(0,'tenant')),empty,true,30000,
        {...process.env,ATTO_BUFFER_CHECKER:sentinel});
      assert(!existsSync(marker),name+' contacted checker for a tenant');
    }
  }
  const reject = a => {
    run(java,[...direct,...a],empty,true);
    run(java,[...truffle,...a,...runtime.with(4,sentinel)],empty,true);
    for (const name of drivers) run(driver(name),args(a),empty,true);
    assert(!existsSync(marker));
  };
  reject(lower.with(0,'tenant'));
  if (pkg==='reverse') {
    for (const bad of [readFileSync(join(here,'escape.atto'),'utf8'),code+' extra',
        code.replace('): Bytes','): int'),code.replace('Bytes payload','Bytes codec'),
        code.replace('return codec','return other'),code.replace('return ', 'spawn actor.send(payload); return ')]) {
      writeFileSync(source,bad);
      assert.throws(()=>lowerNativeMain(bad,grant));
      reject(lower);
    }
    writeFileSync(source,code);
    for (const [i,x] of [[1,'other'],[2,'other'],[3,'bad']]) reject(lower.with(i,x));
  }

  const calls = new Map();
  const guest = file('BufferGuest.java'), classes = file(pkg+'-classes');
  writeFileSync(guest,run(java,[...direct,...lower]).stdout);
  run(java,[...compiler,'-d',classes,join(shared,'BufferHost.java'),guest]);
  calls.set('java',(a,b,d)=>run(java,['-cp',classes,'atto.buffer.BufferGuest',...a],b,d).stdout);
  calls.set('graal',(a,b,d)=>{
    const r = run(java,[...truffle,...lower,...a],b,d);
    if (!d) {
      const identity = r.stderr.toString().trim();
      assert.match(identity,/^native-buffer-v1 runtime=Interpreted target=com\.oracle\.truffle\./);
      identities.add(identity);
    }
    return r.stdout;
  });
  if (imageTool) {
    const exe = file(pkg+'-image');
    run(imageTool,['-J-Xmx3500m','--parallelism=3','--no-fallback','-Ob','-cp',classes,
      '-o',exe,'atto.buffer.BufferGuest'],empty,false,480000);
    calls.set('java-image',(a,b,d)=>run(exe,a,b,d).stdout);
  }
  for (const name of drivers) {
    const exe=file(pkg+'-'+name);
    link(name,exe,run(driver(name),args(lower)).stdout);
    calls.set(name,(a,b,d)=>{
      const frame=run(exe,a,b,d).stdout;
      if (!d) return decode(frame);
    });
  }
  const wrong = (digest[0]==='0'?'1':'0')+digest.slice(1);
  for (const call of calls.values()) {
    for (const [i,x] of [[0,'tenant'],[1,'other'],[2,'other'],[3,wrong],[8,'relative'],[9,'00']]) {
      call(runtime.with(4,sentinel).with(i,x),empty,true);
      assert(!existsSync(marker),'manager ran before admission');
    }
    call(runtime.with(9,'1'),empty,true);
    call(runtime,Buffer.of(1),true);
  }
  // Feed the actual consumers malformed frames and a valid frame followed by
  // process failure. A nonzero exit must take precedence over stdout bytes.
  if (pkg==='reverse') {
    const fake = file('malformed');
    const negative = compileNativeNodeMain(code,{...grant,manager:fake});
    for (const [hex,status] of [['00',0],['ffffffff',0],['0200000041',0],['0000000042',0],['0100000041',1]]) {
      const octets=hex.match(/../g).map(s=>'\\'+parseInt(s,16).toString(8).padStart(3,'0')).join('');
      writeFileSync(fake,"#!/bin/sh\nprintf '"+octets+"'\nexit "+status+"\n",{mode:0o700});
      await assert.rejects(negative.main(empty),status ? /E_NATIVE_EXIT/ : /E_NATIVE_RESULT/);
      for (const [name,call] of calls) {
        // Native launchers exec the manager. Validate its output at the host boundary.
        if (drivers.includes(name)) {
          assert.throws(()=>call(runtime.with(4,fake),empty,false),error=>
            error.code==='ERR_ASSERTION' && (status ? error.actual===status : /invalid frame/.test(error.message)));
        } else call(runtime.with(4,fake),empty,true);
      }
    }
  }
  const js = compileNativeNodeMain(code,grant);
  const denied = async () => {
    const request = [...install.slice(0,-2),'call-buffer',symbol,'0'];
    assert.equal(run(manager,request.with(7,sentinel),empty,true).status,2);
    assert(!existsSync(marker),'helper ran with revoked permission');
    await assert.rejects(js.main(empty),/E_NATIVE_EXIT 2/);
    for (const call of calls.values()) call(runtime,empty,true);
  };
  writeFileSync(lock,approved.replace(symbol,'other'));
  await denied();
  writeFileSync(lock,approved.replace(other.digest,wrong));
  await denied();
  writeFileSync(lock,approved);
  writeFileSync(manifest,declared.replace(other.digest,wrong));
  await denied();
  writeFileSync(manifest,base);
  await denied();
  writeFileSync(manifest,declared);
  for (const input of [empty,Buffer.of(0,255,128,10),randomBytes(1048576)]) {
    const output = expected(input);
    assert.deepEqual(Buffer.from(await js.main(input)),output);
    counts.set('js',(counts.get('js')||0)+1);
    for (const [label,call] of calls) {
      assert.deepEqual(call(runtime.with(9,String(input.length)),input,false),output,label);
      counts.set(label,(counts.get(label)||0)+1);
    }
  }
  console.log('verified',pkg,[...counts.keys()]);
}

try {
  build();
  const modules = [
    modulePin('reverse','reverse_blocking','reverse.atto',join(abi,'build/reverse.so'),x=>Buffer.from(x).reverse()),
    modulePin('bits_codec','invert_blocking','invert.atto',file('invert.so'),x=>x.map(b=>b^255)),
    modulePin('rotate_codec','rotate_left_blocking','rotate.atto',join(abi,'build/rotate.so'),
      x=>x.map(b=>((b<<1)|(b>>>7))&255))
  ];
  const declared = base+'[native]\n'+modules.map(m=>m.pkg+'="'+m.digest+'"\n').join('');
  const approved = 'schema_version="1"\n'+modules.map(m=>'[[modules]]\n'+m.pin).join('');
  for (const [i,mod] of modules.entries()) await exercise(mod,modules[(i+1)%modules.length],declared,approved);
  const executed=new Set();
  for (const [label,n] of counts) {
    assert.equal(n,3*modules.length);
    const repo='atto-source.'+(label==='java-image'?'java':label);
    assert(names.has(repo));
    executed.add(repo);
  }
  const notExecuted=[...names].filter(name=>!executed.has(name));
  console.log(JSON.stringify({profile:'native-buffer-v1',machine,packages:modules.map(m=>m.pkg),counts:Object.fromEntries(counts),
    truffle:[...identities],executed:[...executed],notExecuted}));
  if (process.env.ATTO_REQUIRE_ALL==='1' && notExecuted.length) process.exitCode=1;
} finally {rmSync(tmp,{recursive:true,force:true});}
