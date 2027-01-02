// Adapter for atto-source.rs. The guest runs on the actor host of the playground.
// Arguments: <attoc> <play directory of an atto-lang.github.io checkout>
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execute } from './process.mjs';

export default async ([attocPath, play]) => {
  const attoc = resolve(attocPath);
  const { runTenantWasm } = await import(pathToFileURL(resolve(play, 'node/tenant-vm.mjs')));
  return async ({ dir, source, name }) => {
    const built = await execute(attoc, [source, '-o', `${dir}/main.wasm`]);
    if (built.result !== 0) return { status: 'rejected', text: built.stderr };
    const wasm = new Uint8Array(readFileSync(`${dir}/main.wasm`));
    const run = async () => {
      const done = await runTenantWasm({ tenantId: name, wasm, timeoutMs: 60_000 });
      return { result: done.ok ? Number(done.value) : -1, stdout: done.stdout, stderr: done.message ?? '' };
    };
    return { status: 'built', run };
  };
};
