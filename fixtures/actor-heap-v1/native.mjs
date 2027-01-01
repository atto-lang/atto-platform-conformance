// Adapter for atto-source.llvm and atto-source.cranelift. Both use the native
// runtime in atto-source.llvm.
// Arguments: <llvm|cranelift> <compiler> <atto-source.llvm checkout> [carriers] [sanitize: 0|1]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execute, once } from './process.mjs';

export default async ([backend, compilerPath, checkout, carriers = '4', sanitize = '0']) => {
  const compiler = resolve(compilerPath);
  const builder = resolve(checkout, 'scripts/build-native-source-cli.sh');
  // The first program compiles the runtime objects that the others share.
  const runtime = once();
  return async ({ dir, source }) => {
    const object = `${dir}/main.o`;
    if (backend === 'cranelift') {
      const built = await execute(compiler, ['emit-hosted-nominal-object-v1', source], { encoding: 'buffer' });
      if (built.result !== 0) return { status: 'rejected', text: String(built.stderr) };
      writeFileSync(object, built.stdout);
    } else {
      const built = await execute(compiler, ['--emit-nominal-llvm-v1', source, '-o', `${dir}/main.ll`]);
      if (built.result !== 0) return { status: 'rejected', text: built.stderr };
      const compiled = await execute('clang', ['-Wno-override-module', '-O1', '-c', `${dir}/main.ll`, '-o', object]);
      if (compiled.result !== 0) throw new Error(compiled.stderr);
    }
    const env = { ...process.env, SANITIZE: sanitize, ATTO_RUNTIME_OBJECTS: resolve(dir, '../runtime-objects') };
    const linked = await runtime(() => execute('bash', [builder, object, `${dir}/out`], { env }));
    if (linked.result !== 0) throw new Error(linked.stderr);
    return { status: 'built', run: () => execute(`${dir}/out/native-cli`, ['--carriers', carriers, '--']) };
  };
};
