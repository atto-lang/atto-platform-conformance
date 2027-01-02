// Use a Rust attoc build with local owner permissions enabled.
// node tests/implicit-borrow-rust-wasm.mjs /path/to/attoc
// This local check never changes the official backend registry.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

assert.equal(process.argv.length, 3, 'pass the path to the Rust attoc binary');
const compiler = realpathSync(process.argv[2]);
const root = fileURLToPath(new URL('../', import.meta.url));
execFileSync('python3', ['-BO', 'bin/validate_implicit_argument_borrow.py'], { cwd: root });
const registry = readFileSync(join(root, 'contracts/implicit-argument-borrow-v1.json'));
const cases = JSON.parse(registry).required_cases;
const fixtures = ['pass', 'fail'].flatMap(kind => {
  const dir = 'fixtures/implicit-borrow/' + kind;
  return readdirSync(join(root, dir)).filter(name => name.endsWith('.atto'))
    .map(name => dir + '/' + name);
});
assert.deepEqual(cases.map(entry => entry.path).sort(), fixtures.sort(), 'unregistered borrowing fixture');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
console.log(JSON.stringify({ compiler: digest(readFileSync(compiler)), registry: digest(registry) }));

// Bound guest execution independently of the compiler timeout.
const execute = `
  const bytes = require('node:fs').readFileSync(process.argv[1]);
  const mod = new WebAssembly.Module(bytes);
  if (WebAssembly.Module.imports(mod).length) throw Error('unexpected guest imports');
  const guest = new WebAssembly.Instance(mod, {}).exports;
  const result = guest.main();
  if (guest.panic_code.value !== 0) throw Error('guest panic');
  console.log(String(result));
`;
const dir = realpathSync(mkdtempSync(join(tmpdir(), 'atto-implicit-borrow-')));
let executed = 0;
let rejected = 0;
function check(entry) {
  const { id, path, kind } = entry;
  const out = join(dir, id + '.wasm');
  const result = spawnSync(compiler, [path, '-o', out], {
    cwd: root, timeout: 15000, encoding: 'utf8'
  });
  if (result.error) throw result.error;
  assert.equal(result.signal, null, id);
  const source = readFileSync(join(root, path));
  const record = { id, source: digest(source) };
  if (kind === 'fail') {
    assert.equal(result.status, 1, id + ' ' + result.stderr);
    assert.equal(existsSync(out), false, id + ' emitted an artifact');
    const diagnostic = result.stderr.match(/(?:(\d+):\d+:\s+)?\b(E_[A-Z][A-Z_0-9]*):/);
    const code = diagnostic?.[2];
    assert.equal(code, entry.expected_error, id + ' ' + result.stderr);
    const line = diagnostic[1] ? Number(diagnostic[1]) : undefined;
    if (entry.expected_statement !== undefined) {
      const statement = source.toString('utf8').split(/\r?\n/)[line - 1]?.trim();
      assert.equal(statement, entry.expected_statement, id + ' wrong error site: ' + result.stderr);
    }
    console.log(JSON.stringify({ ...record, code, line }));
    rejected++;
  } else {
    assert.equal(kind, 'pass');
    assert.equal(result.status, 0, id + ' ' + result.stderr);
    const actual = execFileSync(process.execPath, ['-e', execute, out],
      { encoding: 'utf8', timeout: 5000 }).trim();
    assert.equal(actual, String(entry.expected_exit), id);
    console.log(JSON.stringify({ ...record, wasm: digest(readFileSync(out)), actual }));
    executed++;
  }
}

try {
  const failures = [];
  for (const entry of cases) {
    try {
      check(entry);
    } catch (error) {
      failures.push(entry.id);
      console.error(entry.path, error.message);
    }
  }
  assert.equal(failures.length, 0, 'failed cases: ' + failures.join(', '));
  assert.ok(executed >= 29 && rejected >= 44, 'incomplete lifetime corpus');
  console.log(`IMPLICIT_BORROW_RUST_WASM_PASS executed=${executed} rejected=${rejected}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
