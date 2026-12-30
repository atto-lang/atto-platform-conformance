// Run with node bin/borrowed-string-wasm.mjs /absolute/path/to/attoc.
// Negative cases must fail in ownership checking and leave no output.
import {expandedCases} from './borrowed-string-matrix.mjs';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import assert from 'node:assert/strict';

const codes = {borrowed_field:'E_MOVE_FROM_BORROWED_FIELD', transfer:'E_OWNERSHIP', share:'E_SHARE'};
const run = (file, args) => {
  const r = spawnSync(file, args, {encoding:'utf8', timeout:10000});
  if (r.error) throw r.error;
  assert.equal(r.signal, null);
  return r;
};
const guest = `
  const bytes = require('node:fs').readFileSync(process.argv[1]);
  const wasm = new WebAssembly.Instance(new WebAssembly.Module(bytes));
  const result = wasm.exports.main();
  if (result !== 42 && result !== 42n) throw Error('Unexpected result ' + result);
`;
if (!process.argv[2]) throw Error('Provide the Rust attoc binary');
const compiler = resolve(process.argv[2]);
const dir = mkdtempSync(join(tmpdir(), 'atto-getters-'));
const inputs = new Set();
let executed = 0, rejected = 0;
try {
  for (const {id: stem, source: text, expected} of expandedCases()) {
      const input = join(dir, stem + '.atto');
      const output = join(dir, stem + '.wasm');
      assert(!inputs.has(text), 'duplicate input ' + stem);
      inputs.add(text);
      writeFileSync(input, text, {flag:'wx'});
      const r = run(compiler, [input, '-o', output]);
      if (expected.reject) {
        assert.equal(r.status, 1, stem + ': ' + r.stderr);
        assert.equal(r.stderr.match(/: \d+:\d+: (E_[A-Z_]+):/)?.[1], codes[expected.reject], stem + ': ' + r.stderr);
        assert(!readdirSync(dir).includes(stem + '.wasm'), 'unexpected artifact ' + stem);
        rejected++;
      } else {
        assert.equal(expected.exit, 42);
        assert.equal(r.status, 0, stem + ': ' + r.stderr);
        const g = run(process.execPath, ['-e', guest, output]);
        assert.equal(g.status, 0, stem + ': ' + g.stderr);
        executed++;
      }
  }
  assert.deepEqual([executed, rejected], [60, 108]);
  console.log(JSON.stringify({executed, rejected, total:inputs.size}));
} finally {
  rmSync(dir, {recursive:true, force:true});
}
