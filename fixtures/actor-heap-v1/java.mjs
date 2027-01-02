// Adapter for atto-source.java and atto-source.graal.
// Arguments: <launcher: a command that takes the arguments of dev.oreslang.launcher.OresMain> [options...]
import { resolve } from 'node:path';
import { execute } from './process.mjs';

export default async ([launcherPath, ...options]) => {
  const launcher = resolve(launcherPath);
  return async ({ source }) => {
    const checked = await execute(launcher, [...options, '--check', source]);
    if (checked.result !== 0) return { status: 'rejected', text: checked.stderr };
    return { status: 'built', run: () => execute(launcher, [...options, source]) };
  };
};
