// Admission check only. The workflow pins both trees and runs check-profile first.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const [backend, compiler, common, selectionPath] = process.argv.slice(2);
assert.ok(['java', 'graal'].includes(backend));
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const selection = read(selectionPath);
const lock = read(resolve(compiler, 'vendor/atto-stdlib/lock.json'));
const {readLibraryTree, planCompilerImports} =
  await import(pathToFileURL(resolve(common, 'src/library-layers.mjs')));
const tree = readLibraryTree(common);
const manifest = read(resolve(common, 'contracts/library-layers-v1.json'));
const units = new Map(manifest.sources.map(u => [u.path, u]));
const adopted = new Set(lock.units.map(u => u.source));
assert.equal(adopted.size, 181);
const plan = (profile, roots, grants = [], adoption = lock) =>
  planCompilerImports(manifest, tree, profile, roots, grants, backend, selection, adoption);
const grants = {
  core: [],
  alloc: ['allocator'],
  std: ['allocator', 'host.scheduler', 'os.fs', 'os.process', 'os.stdio'],
  actor: ['allocator']
};
const counts = {};
for (const [layer, allowed] of Object.entries(grants)) {
  const roots = [...adopted].filter(path => units.get(path).layer === layer);
  const result = plan(layer, roots, allowed);
  assert.equal(result.execution, 'NOT_EXECUTED');
  assert.deepEqual(result.required, allowed);
  const seen = new Set();
  for (const path of result.ordered) {
    assert.ok(adopted.has(path) && !seen.has(path), path);
    for (const dep of units.get(path).imports) assert.ok(seen.has(dep), dep);
    seen.add(path);
  }
  for (const path of roots) assert.ok(seen.has(path), path);
  counts[layer] = roots.length;
}
assert.deepEqual(counts, {core: 90, alloc: 49, std: 37, actor: 5});
const arena = 'stdlib/alloc/arena.atto', io = 'stdlib/std/io.atto';
const deployment = 'stdlib/actor/deployment.atto';
assert.throws(() => plan('core', [arena]), /E_LIBRARY_LAYER/);
assert.throws(() => plan('alloc', [io], grants.alloc), /E_LIBRARY_LAYER/);
assert.throws(() => plan('actor', [io], grants.actor), /E_LIBRARY_LAYER/);
assert.throws(() => plan('std', [deployment], grants.std), /E_LIBRARY_LAYER/);
assert.throws(() => plan('alloc', [arena]), /E_LIBRARY_CAPABILITY.*missing allocator/);
assert.throws(() => plan('std', [io]), /E_LIBRARY_CAPABILITY.*missing os.stdio/);
const missing = {...lock, units: lock.units.filter(u => u.source !== 'stdlib/core/mem.atto')};
assert.throws(() => plan('alloc', [arena], grants.alloc, missing), /E_LIBRARY_PROFILE.*unadopted dependency/);
console.log(JSON.stringify({backend, planned: counts, execution: 'NOT_EXECUTED'}));
