// Run from a clean, pinned compiler checkout via reactive_profiles.sh.
// Guest code is supplied only by the independent specification inventory.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [mode, input] = process.argv.slice(2);
assert(['js', 'llvm', 'wasm'].includes(mode));
const corpus = JSON.parse(readFileSync(input));
assert.equal(corpus.length, 152);
assert.equal(new Set(corpus.map(c => c.id)).size, 152);
const js = mode === 'js' ? await import(pathToFileURL(resolve('src/compiler.mjs'))) : null;

function run(tool, args, source) {
  const p = spawnSync(tool, args, { input: source, encoding: 'utf8', timeout: 15000 });
  if (p.error) throw p.error;
  assert.equal(p.signal, null);
  return p;
}
function checked(tool, args) {
  const p = run(tool, args);
  assert.equal(p.status, 0, p.stderr);
  return p.stdout;
}

function twice(fn, expected) {
  for (let n = 0; n < 2; n++) {
    if (expected !== 'overflow') assert.equal(fn(), BigInt(expected));
    else if (mode === 'js') assert.throws(fn, { name: 'RangeError', message: 'E_REACTIVE_OVERFLOW' });
    else assert.throws(fn, WebAssembly.RuntimeError);
  }
}

async function execute({ source, expected }, stem) {
  if (mode === 'js') {
    if (expected === 'reject') return assert.throws(() => js.compile(source), js.CompileError);
    const file = stem + '.mjs';
    writeFileSync(file, js.compile(source));
    return twice((await import(pathToFileURL(file))).main, expected);
  }
  if (mode === 'wasm') {
    const wasm = stem + '.wasm';
    writeFileSync(stem + '.atto', source);
    const p = run('./rx-wasm', [stem + '.atto', wasm]);
    if (expected === 'reject') {
      assert.equal(p.status, 2);
      assert(!existsSync(wasm) && !p.stdout && p.stderr.trim());
      return;
    }
    assert.equal(p.status, 0, p.stderr);
    const instance = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(wasm)));
    return twice(instance.exports.main, expected);
  }

  const p = run('./rxc', [], source);
  if (expected === 'reject') {
    assert.equal(p.status, 2);
    assert.equal(p.stdout, '');
    assert.match(p.stderr, /^E_REACTIVE_INT:/);
    return;
  }
  assert.equal(p.status, 0, p.stderr);
  assert(p.stdout.trim());
  writeFileSync(stem + '.ll', p.stdout);
  checked('clang', ['-O2', '-c', stem + '.ll', '-o', stem + '.o']);
  checked('clang++', ['-O2', '-no-pie', '-fsanitize=address,undefined', '-fno-sanitize-recover=all',
    'bridge.o', stem + '.o', '-o', stem]);
  const guest = run(stem, []);
  if (expected === 'overflow') {
    assert.equal(guest.status, 70);
    assert.equal(guest.stderr.trim(), 'E_REACTIVE_NATIVE');
    assert.equal(guest.stdout, '');
  } else {
    assert.equal(guest.status, expected);
    assert.equal(guest.stderr, '');
    assert.equal(guest.stdout, String(expected) + '\n');
  }
}

const revision = checked('git', ['rev-parse', 'HEAD']).trim();
// Keep JS guests in package scope so the emitted self-import resolves normally.
const work = mkdtempSync(resolve('signal-cases-'));
try {
  for (const [index, entry] of corpus.entries()) {
    try {
      await execute(entry, join(work, String(index)));
    } catch (cause) {
      throw new Error(mode + ' failed ' + entry.id, { cause });
    }
    console.log(JSON.stringify({ case: entry.id, mode, revision,
      source: createHash('sha256').update(entry.source).digest('hex'), outcome: entry.expected }));
  }
  console.log(mode, 'matched', corpus.length);
} finally {
  rmSync(work, { recursive: true, force: true });
}
