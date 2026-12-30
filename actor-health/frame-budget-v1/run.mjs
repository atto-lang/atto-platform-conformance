import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const cases = JSON.parse(readFileSync(new URL('cases.json', import.meta.url), 'utf8'));
const [backend, rootArg, compiler, clang] = process.argv.slice(2);
assert(rootArg && ['js', 'llvm'].includes(backend), 'run.mjs js|llvm ROOT [COMPILER CLANG]');
const root = resolve(rootArg);
const dir = mkdtempSync(join(tmpdir(), 'atto-budget-'));

function route(actor, n) {
  const buffer = new ArrayBuffer(8);
  new DataView(buffer).setBigInt64(0, BigInt(n), true);
  return actor.on_route({actor_id:1, wire_type:'i64', buffer});
}

async function jsAdapter() {
  const {transpile_to_worker} = await import(pathToFileURL(join(root,'src/transpile-worker.mjs')));
  const source = policy => policy + `
define actor Subject receives int as
  let int total = 0;
  receive(ActorMail<int> mail): void {
    self.total = self.total + mail.value;
    stdio.println(self.total);
    return;
  }
end
pub fnc main(): int {
  val counter = spawn Subject();
  return 0;
}`;
  async function instantiate(policy, tenant) {
    const file = join(dir, tenant + '.mjs');
    writeFileSync(file, transpile_to_worker(source(policy)).module_source);
    const module = await import(pathToFileURL(file));
    const actor = await module.create_tenant({tenant, generation:1});
    await actor.on_message();
    return actor;
  }
  return async c => {
    if (c.reject) {
      assert.throws(() => transpile_to_worker(source(c.policy)), /E_ACTOR_FRAME_BUDGET/);
      return;
    }
    const peer = await instantiate('', 'peer');
    const owner = await instantiate(c.policy, c.id);
    for (let n = 1; n <= c.successes; ++n)
      assert.equal((await route(owner,1)).stdout, n + '\n');
    if (c.exhausted) {
      await assert.rejects(route(owner,1), e => e.actor_failure?.kind === 'panic'
        && e.actor_failure.reason === 'E_ACTOR_FRAME_BUDGET');
      await assert.rejects(route(owner,1), /E_ACTOR_TERMINATED/);
    }
    assert.equal((await route(peer,42)).stdout, '42\n');
  };
}

function exec(cmd, args, expected = 0) {
  const r = spawnSync(cmd, args, {cwd:dir, encoding:'utf8', timeout:60000, maxBuffer:8<<20});
  if (r.error) throw r.error;
  assert.equal(r.status, expected, cmd + ' ' + (r.signal ?? '') + ' ' + r.stderr);
  assert.doesNotMatch(r.stderr, /runtime error:|AddressSanitizer|UndefinedBehaviorSanitizer/);
  return r;
}

function llvmAdapter() {
  assert(compiler && clang);
  const cpp = join(root, 'src/main/cpp');
  const runtime = ['ActorOwnedI64Heap','NativeActorScheduler','NativeOresVM','NativeActorFuture',
    'SourceActorBootstrap','NativeActorLogicalFramesV1','NativeExecutionContextStore',
    'NativeContinuationStore','NativeAwaitTraceBridge','NativeLogicalTrace'];
  const flags = ['-O1','-fsanitize=address,undefined','-fno-sanitize-recover=all','-pthread'];
  exec(clang, [...flags,'-std=c11','-I',cpp,'-DORESLANG_SOURCE_ACTOR_TESTING','-c',
    ...runtime.map(name => join(cpp,'oreslang/runtime',name+'.c')),
    fileURLToPath(new URL('driver.c', import.meta.url))]);
  const actor = name => `define actor ${name} as {
    let total: int = 0;
    pub fnc on_message(int n): int { total = total + n; return total; }
  }`;
  return c => {
    const src = join(dir,'budget.atto');
    writeFileSync(src, [c.policy, actor('Subject'), actor('Peer'),
      'pub fnc main(): int { const a = spawn Subject(); const b = spawn Peer();',
      'a.send(1); b.send(42); stop a; stop b; return 42; }'].join('\n'));
    const ir = exec(resolve(compiler), [src], c.reject ? 1 : 0);
    if (c.reject) {
      assert.equal(ir.stdout.trim(), '');
      assert.match(ir.stderr, /frame budget|FrameBudget|actor frame limit/i);
      return;
    }
    writeFileSync(join(dir,'guest.ll'), ir.stdout);
    exec(clang, [...flags, 'guest.ll', 'driver.o', ...runtime.map(n=>n+'.o'),
      '-Wl,--wrap=main', '-o', 'guest']);
    assert.equal(exec(join(dir,'guest'), [String(c.successes), String(+c.exhausted)]).stdout.trim(),
      'OWNER_AND_PEER_VERIFIED');
  };
}

try {
  assert.equal(cases.length, 14);
  assert.equal(new Set(cases.map(c=>c.id)).size, cases.length);
  const run = backend === 'js' ? await jsAdapter() : llvmAdapter();
  for (const c of cases) {
    assert.match(c.id, /^[a-z][a-z0-9-]*$/);
    assert.equal(typeof c.policy, 'string');
    if (c.reject !== true) {
      assert.equal(c.reject, undefined);
      assert(Number.isInteger(c.successes) && c.successes >= 0 && c.successes <= 65);
      assert.equal(typeof c.exhausted, 'boolean');
    }
    console.log('RUN',backend,c.id);
    await run(c);
    console.log('PASS',backend,c.id);
  }
} finally {
  rmSync(dir,{recursive:true,force:true});
}
