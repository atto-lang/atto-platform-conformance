// Truffle on the JVM. --mode=aot disables guest JIT here, it does not compile the guest.
import assert from 'node:assert/strict';
import { execute } from './process.mjs';

export default async (args) => {
  assert(args.length === 2 && args.every(Boolean), 'graal.mjs JAVA CLASSPATH');
  const [java, cp] = args;
  const launch = ['--enable-native-access=ALL-UNNAMED', '-cp', cp,
    'dev.oreslang.launcher.OresMain', '--mode=aot'];
  console.log('atto-source.graal Truffle JVM interpreter-only');
  return async ({ source }) => {
    const checked = await execute(java, [...launch, '--check', source]);
    if (checked.result !== 0) {
      if (checked.result !== 1 || !/^oreslang: /m.test(checked.stderr)) throw new Error(checked.stderr);
      return { status: 'rejected', text: checked.stderr };
    }
    return { status: 'built', run: () => execute(java, [...launch, source]) };
  };
};
