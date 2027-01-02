// Truffle on the JVM. --mode=aot disables guest JIT here, it does not compile the guest.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { execute } from './process.mjs';

export default async (args) => {
  assert(args.length === 2 && args.every(Boolean), 'graal.mjs JAVA CHECKOUT');
  const [java, checkout] = args;
  const cwd = resolve(checkout);
  const cp = 'target/classes' + delimiter + readFileSync(join(cwd,'target/classpath.txt'), 'utf8').trim();
  const launch = ['--enable-native-access=ALL-UNNAMED', '-Dpolyglot.engine.WarnInterpreterOnly=false', '-cp', cp,
    'dev.oreslang.launcher.OresMain', '--mode=aot'];
  console.log('atto-source.graal Truffle JVM interpreter-only');
  return async ({ source }) => {
    const checked = await execute(java, [...launch, '--check', source], {cwd});
    if (checked.result !== 0) {
      if (checked.result !== 1 || !/^.*main[.]atto:[0-9]+:[0-9]+: error: /m.test(checked.stderr)) throw new Error(checked.stderr);
      return { status: 'rejected', text: checked.stderr };
    }
    return { status: 'built', run: () => execute(java, [...launch, source], {cwd}) };
  };
};
