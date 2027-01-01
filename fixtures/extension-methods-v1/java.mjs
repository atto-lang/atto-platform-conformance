// Adapter for the Java compiler in atto-source.java.
// Arguments: <oreslang launcher: a command that takes the OresMain arguments>
//
// Each case is checked first and then run, so a rejection and a run-time
// failure cannot be confused: a program that passes --check must also run.
// `result` is the process exit status, so only 0 to 255 can be observed.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const DIAGNOSTIC = /^(?:oreslang: |.*:\d+:\d+: error: )/m;

const files = (dir) => readdirSync(dir, { recursive: true }).map(String).sort().join('\n');

export default function adapter([launcherPath, ...options]) {
  assert.ok(launcherPath, 'java adapter needs the path to an oreslang launcher');
  const launcher = resolve(launcherPath);
  const run = (args, cwd) => {
    const done = spawnSync(launcher, [...options, ...args], { cwd, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 << 20 });
    if (done.error) throw done.error;
    assert.equal(done.signal, null, `compiler was killed by ${done.signal}`);
    return done;
  };

  return ({ dir, entry }) => {
    const before = files(dir);
    const source = join(dir, entry);
    const checked = run(['--check', source], dir);
    if (checked.status !== 0) {
      // Truffle prints its own warnings; a diagnostic is `file:line:column: error: ...`.
      const text = checked.stderr.split('\n').filter((line) => DIAGNOSTIC.test(line)).join('\n');
      assert.equal(checked.status, 1, `unexpected status ${checked.status}: ${checked.stderr}`);
      assert.ok(text, `compiler failed without a diagnostic: ${checked.stderr}`);
      const executed = run([source], dir);
      assert.ok(executed.status === 1 && executed.stdout === '' && DIAGNOSTIC.test(executed.stderr),
        'a program that --check rejects must not run');
      const artifact = files(dir) !== before;
      return { status: 'rejected', code: text.match(/\bE_[A-Z0-9_]+\b/)?.[0] ?? 'UNCODED', artifact };
    }
    const guest = run([source], dir);
    assert.ok(!DIAGNOSTIC.test(guest.stderr), `--check accepted a program that fails to run: ${guest.stderr}`);
    return { status: 'ran', result: BigInt(guest.status), stdout: guest.stdout };
  };
}
