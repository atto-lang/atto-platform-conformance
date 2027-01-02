#!/usr/bin/env node
// Run from a trusted Spin checkout with reviewed compiler launchers.
// node spin-matrix.mjs SPIN CONFIG.json > results.json
// Each backend needs {root, probe, adapter}. probe speaks the backend CLI,
// adapter implements Spin's server flags. Missing adapters never count as passes.
import {spawn, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, readFileSync, realpathSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const backends = {java:'java', llvm:'llvm-cpp', net:'net', cranelift:'cranelift', graal:'graal'};
const javaLanes = {
  java: {repository:'atto-source.java', adapter:'java-native.sh', mode:'direct-native-image'},
  graal: {repository:'atto-source.graal', adapter:'graal-guest.sh', mode:'hosted-truffle'}
};
const nominalLanes = {
  llvm: {binary:'atto-llvm', adapter:'scripts/replay-native-nominal-source.py'},
  cranelift: {binary:'orescranelift', adapter:'scripts/replay-cranelift-native.py'},
  net: {binary:'oresnet', adapter:'verification/run-native-source.py'}
};
// Resolve the compiler and its native replay driver from the same checkout.
// Legacy diagnostic probes keep their original labels and command lines.
export function nominalLane(name, origin, root, probe, adapter) {
  const lane = nominalLanes[name];
  const repository = 'atto-source.'+name;
  const repo = origin.match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)atto-lang\/(atto-source\.(?:llvm|cranelift|net))(?:\.git)?\/?$/i);
  if (!lane || repo?.[1].toLowerCase()!==repository)
    throw Error(name+' requires its native atto-lang compiler checkout');
  if (!probe.startsWith(root+'/') || !probe.endsWith('/'+lane.binary))
    throw Error(name+' requires a built '+lane.binary+' in its compiler checkout');
  if (adapter!==undefined && adapter!==resolve(root,lane.adapter))
    throw Error(name+' requires its tracked native replay adapter');
  return {repository:'atto-lang/'+repository, adapter:lane.adapter, label:name+'-nominal'};
}
export function passed(rows) {
  return Object.keys(backends).every(name=>rows[name]?.status===
    (name==='graal' ? 'PASSED_HOSTED_SUITE' : 'PASSED_SUITE'));
}
export function javaLane(name, origin, spin, probe, adapter) {
  const lane = javaLanes[name];
  const repo = origin.match(/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)atto-lang\/(atto-source\.(?:java|graal))(?:\.git)?\/?$/i);
  if (repo?.[1].toLowerCase()!==lane.repository)
    throw Error(name+' requires the atto-lang/'+lane.repository+' checkout');
  const expected = resolve(spin,'scripts/adapters',lane.adapter);
  if (probe!==expected || (adapter!==undefined && adapter!==expected))
    throw Error(name+' requires Spin’s '+lane.adapter+' for the probe and execution');
  return lane;
}
const signalPid = (pid, name) => { try { process.kill(pid, name); } catch (e) {
  if (e.code!=='ESRCH' && e.code!=='EPERM') throw e; } };
// Kill the child, its descendants and their process groups. GNU timeout, which
// the Spin scripts use, leaves the child's group, so killing one group is not
// enough. Processes are stopped before the next listing so none can fork away.
function killTree(root) {
  const stopped = new Set(), groups = new Set([root]);
  for (;;) {
    const list = spawnSync('ps',['-axo','pid=,ppid=,pgid='],{encoding:'utf8',maxBuffer:16*1024*1024}).stdout
      .trim().split('\n').map(l=>l.trim().split(/\s+/).map(Number));
    const own = list.find(([pid])=>pid===process.pid)?.[2], members = new Set([root]);
    for (let grew=true; grew;) {
      grew = false;
      for (const [pid,parent,group] of list) {
        if (!members.has(pid) && pid!==process.pid && (members.has(parent) || groups.has(group))) {
          members.add(pid); grew = true;
        }
        if (members.has(pid) && group!==own && !groups.has(group)) { groups.add(group); grew = true; }
      }
    }
    const fresh = [...members].filter(pid=>!stopped.has(pid));
    if (!fresh.length) break;
    for (const pid of fresh) { signalPid(pid,'SIGSTOP'); stopped.add(pid); }
  }
  for (const pid of stopped) signalPid(pid,'SIGKILL');
}
// A failure keeps the output produced so far in `stdout` and `stderr`.
export function run(cwd, cmd, args, env = {}, timeout = 900000, maxBuffer = 16*1024*1024) {
  return new Promise(done=>{
    const p = spawn(cmd, args, {cwd, detached:true, stdio:['ignore','pipe','pipe'], env:{...process.env,...env}});
    const out = {stdout:[], stderr:[]};
    let size = 0, error;
    const stop = message => { if (!error) { error = message; killTree(p.pid); } };
    const timer = setTimeout(()=>stop('timed out after '+timeout+' ms'), timeout);
    for (const name of ['stdout','stderr']) p[name].on('data',chunk=>{
      if (size<maxBuffer) out[name].push(chunk);
      if ((size+=chunk.length)>=maxBuffer) stop('output exceeded '+maxBuffer+' bytes');
    });
    p.on('error',e=>{ error = e.message; clearTimeout(timer); finish(null); });
    // Background processes the command left behind would hold the pipes open.
    p.on('exit',()=>{ clearTimeout(timer); signalPid(-p.pid,'SIGKILL'); });
    p.on('close',code=>finish(code));
    const finish = code => done({exit:error ? null : code, ...(error && {error}),
      stdout:Buffer.concat(out.stdout).toString(), stderr:Buffer.concat(out.stderr).toString()});
  });
}
function git(root,...args) {
  const p = spawnSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024});
  if (p.error) throw p.error;
  if (p.status !== 0) throw Error(p.stderr);
  return p.stdout.trim();
}
function revision(root) {
  if (git(root,'rev-parse','--show-toplevel') !== root ||
      git(root,'status','--porcelain','--untracked-files=all','--ignore-submodules=none'))
    throw Error('Expected clean checkout at '+root);
  return git(root,'rev-parse','HEAD');
}
function digest(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}
// Keep evidence validation in the Rust checker shared by all five rows.
export const receiptManifest = fileURLToPath(new URL('./spin-receipts/Cargo.toml',import.meta.url));
export function receipts(input) {
  const result = spawnSync('cargo',['run','--quiet','--locked','--manifest-path',receiptManifest],
    {encoding:'utf8',input:JSON.stringify(input),timeout:180000});
  if (result.error) throw result.error;
  if (result.status!==0) throw Error(result.stderr.trim() || 'Spin receipt validation failed');
  return JSON.parse(result.stdout);
}
async function check(spin, sha, name, cfg, row) {
  if (!cfg) return;
  const root = realpathSync(cfg.root), probe = realpathSync(cfg.probe);
  row.compiler = revision(root);
  row.compilerTree = git(root, 'rev-parse', 'HEAD^{tree}');
  row.probeHash = digest(probe);
  const adapter = cfg.adapter ? realpathSync(cfg.adapter) : undefined;
  const env = {};
  let label = backends[name];
  if (cfg.probeMode!==undefined) {
    if (cfg.probeMode!=='nominal-v1') throw Error('Unknown probe mode');
    const lane = nominalLane(name,git(root,'remote','get-url','origin'),root,probe,adapter);
    if (adapter) git(root,'ls-files','--error-unmatch','--',lane.adapter);
    row.repository = lane.repository;
    row.probeMode = cfg.probeMode;
    label = lane.label;
    if (name==='llvm')
      Object.assign(env,{ATTO_LLVM_COMPILER_ROOT:root,ATTO_LLVM_NOMINAL_COMPILER:probe});
    if (name==='cranelift')
      Object.assign(env,{ATTO_CRANELIFT_REPLAY_COMPILER_ROOT:root,ATTO_CRANELIFT_REPLAY_COMPILER_BINARY:probe,
        ATTO_CRANELIFT_REPLAY_COMPILER_SHA:row.compiler});
  } else if (javaLanes[name]) {
    const lane = javaLane(name,git(root,'remote','get-url','origin'),spin,probe,adapter);
    git(spin,'ls-files','--error-unmatch','--','scripts/adapters/'+lane.adapter);
    row.repository = 'atto-lang/'+lane.repository;
    row.mode = lane.mode;
    Object.assign(env,{SPIN_JAVA_CHECKOUT:root,SPIN_JAVA_SHA:row.compiler});
  }
  row.check = await run(spin,'bash',['scripts/probe-compiler-entrypoints.sh',label,probe],env);
  if (row.check.exit !== 0) { row.status='FAILED'; return; }
  const summary = row.check.stdout.trimEnd().split('\n').at(-1);
  const count = (row.check.stdout.match(/^PROBE /gm)||[]).length;
  const expectedCount = git(spin,'ls-files','--','examples/*.atto','tests/*.atto',
    'verification/html_text.atto','verification/http_text_actor.atto','verification/http_unary_actor.atto')
    .split('\n').filter(path=>path && path!=='examples/render_support/page.atto').length;
  if (count !== expectedCount || summary !== 'COMPILE_ONLY backend='+label+' passed='+count+' failed=0 guest_execution=NOT_EXECUTED')
    throw Error('Incomplete compiler probe inventory');
  if (!adapter) { row.status='PARTIAL'; return; }
  row.adapterHash = digest(adapter);
  const sources = git(spin,'ls-files','-z','--','*.atto').split('\0').filter(Boolean);
  row.adapterBlob = git(spin,'hash-object','--',adapter);
  // Take the inventory from the gitlink in this Spin commit, independently of the replay log.
  const routerRoot = resolve(spin, 'dependencies/http-routing');
  row.router = git(spin,'rev-parse',sha+':dependencies/http-routing');
  if (revision(routerRoot)!==row.router) throw Error('Router revision differs from Spin');
  row.routerBaseline = git(routerRoot,'show',row.router+':SOURCE_REF');
  const routerGuests = git(routerRoot,'ls-tree','-r','-z','--name-only',row.router,'--','tests')
    .split('\0').filter(path=>/^tests\/(router_semantics|guest_[^/]+)\.atto$/.test(path));
  const cli = name;
  row.execution = await run(spin,'bash',['scripts/check-portable-server.sh',cli,sha,root,row.compiler,adapter],env);
  if (revision(spin)!==sha || revision(root)!==row.compiler ||
      digest(adapter)!==row.adapterHash || digest(probe)!==row.probeHash)
    throw Error('Source or launcher changed during execution');
  if (row.execution.exit!==0) { row.status='FAILED'; return; }
  row.expected = receipts({backend:cli,nominal_probe:row.probeMode==='nominal-v1',spin:sha,compiler:row.compiler,adapter:row.adapterBlob,
    router:row.router,router_baseline:row.routerBaseline,router_guests:routerGuests,
    sources,probe:row.check.stdout,execution:row.execution.stdout});
  row.status = name==='graal' ? 'PASSED_HOSTED_SUITE' : 'PASSED_SUITE';
}
// Node resolves symlinks in the module URL, while argv can retain /tmp on macOS.
if (process.argv[1] && existsSync(process.argv[1]) &&
    realpathSync(process.argv[1])===realpathSync(fileURLToPath(import.meta.url))) {
  const spin=realpathSync(process.argv[2]), config=JSON.parse(readFileSync(process.argv[3],'utf8'));
  const sha=revision(spin), rows={};
  for (const name of Object.keys(backends)) {
    const row=rows[name]={status:'NOT_EXECUTED'};
    try { await check(spin,sha,name,config[name],row); }
    catch(e) { row.status='FAILED'; row.error=e.message; }
  }
  console.log(JSON.stringify({spin:sha,spinTree:git(spin,'rev-parse','HEAD^{tree}'),rows},null,2));
  if (!passed(rows)) process.exitCode=1;
}
