// Direct JVM class output only. No OresMain or source argument at guest launch.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { execute } from './process.mjs';

export default async (args) => {
  assert(args.length === 2 && args.every(Boolean), 'java.mjs JAVA CHECKOUT');
  const [java, checkout] = args;
  const cwd = resolve(checkout);
  const cp = 'target/classes' + delimiter + readFileSync(join(cwd,'target/classpath.txt'), 'utf8').trim();
  const jvm = ['--enable-native-access=ALL-UNNAMED', '-cp'];
  console.log('atto-source.java direct JVM classes');
  return async ({ dir, source }) => {
    const output = join(dir, 'classes');
    const built = await execute(java, [...jvm, cp, 'dev.oreslang.compiler.ActorProgramAotCli', source, output], {cwd});
    if (built.result !== 0) {
      assert(!existsSync(output), 'refused compiler output was published');
      if (built.result !== 1 || !/java\.lang\.IllegalArgumentException:/.test(built.stderr) ||
          /build-time javac failed/.test(built.stderr)) throw new Error(built.stderr);
      return { status: 'rejected', text: built.stderr };
    }
    const entry = built.stdout.trim();
    assert.match(entry, /^dev\.oreslang\.generated\.ActorProgram_[a-f0-9]{64}$/);
    const bytes = readFileSync(join(output, entry.replaceAll('.', '/') + '.class'));
    assert.equal(bytes.readUInt32BE(), 0xcafebabe);
    return { status: 'built', run: () => execute(java, [...jvm, output + delimiter + cp, entry], {cwd}) };
  };
};
