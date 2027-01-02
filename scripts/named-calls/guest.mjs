import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [, , backend, compiler, work] = process.argv;
const js = backend === 'js';
const { compileProgramV2: compileJS, ProgramCompileError } = js
  ? await import(pathToFileURL(join(compiler, 'src/program-v2.mjs'))) : {};
const input = join(work, 'guest.atto');
const output = join(work, 'guest.wasm');

function compile(source, reject, id, code) {
  if (js) {
    if (reject) return assert.throws(() => compileJS(source),
      error => error instanceof ProgramCompileError && (!code || error.code === code), id);
    return Buffer.from(compileJS(source));
  }
  writeFileSync(input, source);
  rmSync(output, { force: true });
  const result = spawnSync(compiler, [input, '-o', output], { timeout: 30000, encoding: 'utf8' });
  assert.ifError(result.error);
  if (reject) {
    assert.ok(result.status > 0 && result.stderr && !existsSync(output), id);
    assert.doesNotMatch(result.stderr, /panicked/);
    if (code) assert.ok(result.stderr.includes(code), id + " " + result.stderr);
    return;
  }
  assert.equal(result.status, 0, id + ' ' + result.stderr);
  return readFileSync(output);
}

async function execute(bytes) {
  if (js) return (await import('data:text/javascript;base64,' + bytes.toString('base64'))).main();
  const atto = new Proxy({}, { get: (_, name) => () => { throw Error(String(name)); } });
  const { instance } = await WebAssembly.instantiate(bytes, { atto });
  const actual = instance.exports.main();
  assert.equal(instance.exports.panic_code.value, 0);
  return actual;
}

for (const c of JSON.parse(readFileSync(0, 'utf8'))) {
  const actual = compile(c.source, !c.control, c.id, c.expected.code);
  if (c.control) {
    const control = compile(c.control, false, c.id);
    assert.equal(await execute(actual), BigInt(c.expected.decimal), c.id);
    assert.equal(await execute(control), BigInt(c.expected.decimal), c.id);
    assert.ok(actual.equals(control), c.id + ' artifact mismatch');
  }
}
