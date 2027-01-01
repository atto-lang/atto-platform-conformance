// Adapter for atto-source.net.
// Arguments: <checkout> <compiler output directory> <runtime output directory> [command that runs a .dll]
// With the command, a program built here can run on another .NET, such as a 32-bit one.
import { resolve } from 'node:path';
import { execute } from './process.mjs';

export default async ([checkout, compiler, runtime, launcher]) => async ({ dir, source }) => {
  const program = `${dir}/program`;
  const script = resolve(checkout, 'scripts/compile-shared-program.sh');
  const built = await execute('sh', [script, resolve(compiler), resolve(runtime), source, program]);
  if (built.result !== 0) return { status: 'rejected', text: built.stderr };
  // The script's program prints the value of main as its last line.
  const run = async () => {
    const done = await (launcher ? execute(resolve(launcher), [`${program}.net/Program.dll`]) : execute(program, []));
    const last = `${done.result}\n`;
    return done.stdout.endsWith(last) ? { ...done, stdout: done.stdout.slice(0, -last.length) } : { ...done, result: -1 };
  };
  return { status: 'built', run };
};
