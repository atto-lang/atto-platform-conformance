import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';

const [backend, root, folder] = process.argv.slice(2);
const {inputs, cases} = JSON.parse(readFileSync(0, 'utf8'));
const results = [];
if (backend === 'js') {
  const compiler = await import(pathToFileURL(join(root, 'src/program-v2.mjs')));
  for (const {source} of cases) {
    const ir = JSON.parse(JSON.stringify(compiler.compileToProgramIRV2(source)));
    const js = compiler.compileProgramIRV2(ir);
    const guest = await import('data:text/javascript,' + encodeURIComponent(js));
    results.push(inputs.map(x => {
      const value = guest.main(BigInt(x));
      assert.equal(typeof value, 'bigint');
      return Number(value);
    }));
  }
} else if (backend === 'rs') {
  const file = join(folder, 'guest.atto'), out = join(folder, 'guest.wasm');
  for (const {source} of cases) {
    results.push(inputs.map(x => {
      rmSync(out, {force:true});
      writeFileSync(file, source.replace('pub fnc main(', 'fnc probe(') +
          ' pub fnc main():int{return probe(' + x + ');}');
      execFileSync(join(root, 'target/debug/attoc'), [file, '-o', out], {timeout:10000});
      const mod = new WebAssembly.Module(readFileSync(out));
      assert.deepEqual(WebAssembly.Module.imports(mod), []);
      const value = new WebAssembly.Instance(mod).exports.main();
      assert.equal(typeof value, 'bigint');
      return Number(value);
    }));
  }
} else throw new Error('unexpected backend');
process.stdout.write(JSON.stringify(results));
