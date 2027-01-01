// Compile and run every case with one backend adapter.
// usage: node run.mjs [--jobs N] [--rounds N] [--only NAME,NAME] [--cases FILE] ADAPTER.mjs [adapter arguments...]
//
// An adapter default-exports `async (args) => build`. `build({ dir, source, name })`
// resolves to one of:
//   { status: 'built', run: async () => ({ result: number, stdout: string, stderr: string }) }
//   { status: 'rejected', text: string }
//
// Exit 0: every case passed. 1: a case failed. 2: a case was not executed,
// because the compiler does not accept the program.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const options = { jobs: '4', rounds: '1', only: '', cases: 'cases.json' };
while (args[0]?.startsWith('--')) {
  const name = args.shift().slice(2);
  assert.ok(name in options && args.length, `unknown option --${name}`);
  options[name] = args.shift();
}
const [adapterPath, ...rest] = args;
assert.ok(adapterPath, 'usage: node run.mjs [--jobs N] [--rounds N] [--only NAME,NAME] [--cases FILE] ADAPTER.mjs [adapter arguments...]');
const jobs = Number(options.jobs), rounds = Number(options.rounds);
assert.ok(Number.isInteger(jobs) && jobs > 0 && Number.isInteger(rounds) && rounds > 0, '--jobs and --rounds take a positive number');

const { schema, cases } = JSON.parse(readFileSync(new URL(options.cases, import.meta.url), 'utf8'));
const names = options.only ? options.only.split(',') : cases.map((test) => test.name);
for (const name of names) assert.ok(cases.some((test) => test.name === name), `no case '${name}'`);
// The adapters of this folder are found by name from every working directory.
const own = new URL(adapterPath, import.meta.url);
const adapter = basename(adapterPath) === adapterPath && existsSync(own) ? own : pathToFileURL(resolve(adapterPath));
const build = await (await import(adapter)).default(rest);
const work = mkdtempSync(join(realpathSync(tmpdir()), 'atto-actor-heap-'));

export function judge(test, { result, stdout, stderr }) {
  const expected = test.repeat ? Array(test.repeat.times).fill(test.repeat.line) : test.stdout;
  const sorted = (lines) => (test.order === 'any' ? [...lines].sort() : lines);
  const actual = stdout.split('\n').filter((line) => line !== '');
  if (result !== test.result) return `main returned ${result}, expected ${test.result}: ${stderr.slice(0, 300)}`;
  if (JSON.stringify(sorted(actual)) !== JSON.stringify(sorted(expected))) return `printed ${JSON.stringify(stdout).slice(0, 400)}`;
  return null;
}

const totals = { pass: 0, fail: 0, 'not-executed': 0 };
async function check(test) {
  const dir = join(work, test.name);
  mkdirSync(dir);
  const source = join(dir, 'main.atto');
  writeFileSync(source, `${test.source.join('\n')}\n`);
  const started = Date.now();
  let outcome = 'pass', detail = '';
  try {
    const built = await build({ dir, source, name: test.name });
    if (built.status === 'rejected') [outcome, detail] = ['not-executed', built.text.trim().split('\n').slice(0, 2).join(' ').slice(0, 300)];
    for (let round = 0; outcome === 'pass' && round < rounds; round++) {
      const problem = judge(test, await built.run());
      if (problem) [outcome, detail] = ['fail', problem];
    }
  } catch (error) {
    [outcome, detail] = ['fail', `adapter error: ${error.message.slice(0, 400)}`];
  }
  totals[outcome] += 1;
  console.log(`${outcome.padEnd(12)} ${test.rule} ${test.name} ${Date.now() - started} ms${detail ? `: ${detail}` : ''}`);
}
const waiting = cases.filter((test) => names.includes(test.name));
try {
  await Promise.all(Array.from({ length: jobs }, async () => { while (waiting.length) await check(waiting.shift()); }));
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(`${schema}: ${totals.pass} passed, ${totals.fail} failed, ${totals['not-executed']} not executed, ${rounds} rounds`);
process.exitCode = totals.fail ? 1 : totals['not-executed'] ? 2 : 0;
