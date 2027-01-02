import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, lstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generate_corpus } from './scalar-corpus.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const cases = Object.freeze([
  ['precedence', '1 + 2 * 3', 7],
  ['parentheses', '(1 + 2) * 3', 9],
  ['left_assoc', '9 - 4 - 2', 3],
  ['negative_operand', '(-3) * (-4)', 12],
  ['zero', '7 - 7', 0],
  ['boundary', '127', 127],
].map(([id, expr, expected]) => Object.freeze({id, expected,
  source: `pub fnc main(): int { return ${expr}; }\n`})));

function invoke(executable, args, cwd, deadline) {
  const remaining = Number((deadline - process.hrtime.bigint()) / 1000000n);
  if (remaining <= 0) throw Error('pilot time budget exhausted');
  const start = process.hrtime.bigint();
  const r = spawnSync(executable, args, {cwd, shell:false, timeout:Math.min(15000, remaining),
    maxBuffer:4*1024*1024, killSignal:'SIGKILL', stdio:['ignore','pipe','pipe']});
  if (r.error || r.signal || !Number.isInteger(r.status))
    throw Error(`process did not complete: ${r.error?.code ?? r.signal ?? 'unknown'}`);
  return {status:r.status, stdout:r.stdout, stderr:r.stderr,
    elapsed_ns:Number(process.hrtime.bigint()-start)};
}
const wasmRunner = `const fs = require('node:fs');
const m = new WebAssembly.Module(fs.readFileSync(process.argv[1]));
const allowed = new Set(['print_i64','print_bool','print_str','print_newline','print_f64','actor_spawn','actor_send','state_register','state_enter','state_leave']);
const atto = Object.create(null);
for (const i of WebAssembly.Module.imports(m)) {
  if (i.module !== 'atto' || i.kind !== 'function' || !allowed.has(i.name)) throw Error('unexpected import');
  atto[i.name] = () => { throw Error('host call in scalar guest'); };
}
const x = new WebAssembly.Instance(m,{atto}).exports;
const value = x.main();
if (typeof value !== 'bigint' || !x.panic_code || x.panic_code.value !== 0) throw Error('invalid scalar return');
process.stdout.write(String(value));`;

// Only locally trusted, previously built compiler executables. This is not a sandbox.
// Timings are diagnostic only: native link, Wasm emission, and Java launcher
// execution are not equivalent compiler phases. No RSS or provenance is inferred.
export function run_pilot(mode, executable, {count, seed = 1, budget_ms = 300000, shard_index = 0, shard_count = 1} = {}) {
  if (!['java','rust-wasm','llvm-native'].includes(mode) || typeof executable !== 'string' || !isAbsolute(executable)) throw Error('mode and absolute executable required');
  if (!Number.isSafeInteger(budget_ms) || budget_ms < 1 || budget_ms > 3600000)
    throw Error('invalid pilot time budget');
  const all_cases = count === undefined ? cases : generate_corpus(count, seed, { exit_safe: true }).map(f =>
    ({id:f.path.slice(0,-5), source:f.source, expected:f.expected}));
  if (!Number.isInteger(shard_count) || shard_count < 1 || shard_count > 8 ||
      !Number.isInteger(shard_index) || shard_index < 0 || shard_index >= shard_count ||
      shard_count > all_cases.length) throw Error('invalid shard');
  const workload = all_cases.filter((_, i) => i % shard_count === shard_index);
  const deadline = process.hrtime.bigint() + BigInt(budget_ms) * 1000000n;
  const root = mkdtempSync(join(tmpdir(),'atto-scalar-'));
  const results = [];
  try {
    for (const c of workload) {
      const source = join(root,c.id+'.atto'), artifact = join(root,c.id+'.exe');
      writeFileSync(source,c.source,{flag:'wx'});
      let compile = null, guest, artifact_digest = null, actual;
      if (mode === 'java') {
        guest = invoke(executable,[source],root,deadline);
        actual = guest.status;
        if (guest.stdout.length || guest.stderr.length) throw Error(c.id+': unexpected launcher output');
      } else if (mode === 'rust-wasm') {
        compile = invoke(executable,[source],root,deadline);
        if (compile.status !== 0 || compile.stderr.length || !WebAssembly.validate(compile.stdout)) throw Error(c.id+': invalid Wasm compiler output');
        writeFileSync(artifact,compile.stdout,{flag:'wx'});
        artifact_digest = sha256(compile.stdout);
        guest = invoke(process.execPath,['-e',wasmRunner,artifact],root,deadline);
        if (guest.status !== 0 || guest.stderr.length || guest.stdout.toString() !== String(c.expected)) throw Error(c.id+': Wasm guest mismatch');
        actual = c.expected;
      } else {
        compile = invoke(executable,[source,'-o',artifact],root,deadline);
        if (compile.status !== 0) throw Error(c.id+': native compiler failed');
        const stat = lstatSync(artifact);
        if (!stat.isFile() || stat.size > 64 * 1024 * 1024) throw Error(c.id+': invalid native artifact size or type');
        const bytes = readFileSync(artifact);
        if (bytes.length < 64 || !bytes.subarray(0,4).equals(Buffer.from([127,69,76,70])) || bytes[4] !== 2) throw Error(c.id+': missing ELF64');
        artifact_digest = sha256(bytes);
        guest = invoke(artifact,[],root,deadline);
        actual = guest.status;
        if (guest.stdout.length || guest.stderr.length) throw Error(c.id+': unexpected native guest output');
      }
      if (actual !== c.expected || readFileSync(source,'utf8') !== c.source) throw Error(c.id+': result or source mismatch');
      results.push({id:c.id,source_digest:sha256(c.source),expected:c.expected,actual,artifact_digest,
        compile_elapsed_ns:compile?.elapsed_ns??null,guest_elapsed_ns:guest.elapsed_ns});
      rmSync(source);
      if (mode !== 'java') rmSync(artifact);
    }
    return {mode,scope:'local_scalar_pilot',workload:count === undefined ? 'fixed' : 'generated', seed:count === undefined ? null : seed, case_count:workload.length, ...(shard_count===1 ? {} : {shard_index,shard_count}), authenticated:false,performance_comparable:false,results};
  } finally { rmSync(root,{recursive:true,force:true}); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (![4,6,7].includes(process.argv.length)) throw Error('usage: node scalar-pilot.mjs MODE ABSOLUTE_EXECUTABLE [COUNT SEED [BUDGET_MS]]');
  const options = process.argv.length === 4 ? {} : {count:Number(process.argv[4]),seed:Number(process.argv[5]),budget_ms:process.argv[6] === undefined ? 300000 : Number(process.argv[6])};
  console.log(JSON.stringify(run_pilot(process.argv[2],process.argv[3],options),null,2));
}
