// Host-only checks of the actor heap programs and their runner. These do not
// compile Atto; see fixtures/actor-heap-v1/README.md for real runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../fixtures/actor-heap-v1/', import.meta.url));
const { schema, cases } = JSON.parse(readFileSync(join(root, 'cases.json'), 'utf8'));

test('every case is complete and has its own name', () => {
  assert.equal(schema, 'atto-actor-heap-v1');
  assert.deepEqual([cases.length, new Set(cases.map((c) => c.name)).size], [31, 31]);
  assert.equal(cases.filter((c) => c.name.startsWith('core-')).length, 6);
  for (const c of cases) {
    assert.match(c.name, /^[a-z0-9-]+$/);
    assert.match(c.rule, /^(1\.[1-7]|18 S-67)$/, c.name);
    assert.ok(Number.isInteger(c.result), c.name);
    assert.ok((c.stdout === undefined) !== (c.repeat === undefined), c.name);
    assert.ok(c.stdout ? c.stdout.length > 0 : c.repeat.times > 0, c.name);
    assert.ok(c.order === undefined || c.order === 'any', c.name);
    const source = c.source.join('\n');
    assert.match(source, /^define (?:serial )?actor /m, c.name);
    // Top-level bindings in actor bodies are no longer valid, even in serial actors.
    for (const [,body] of source.matchAll(/^define (?:serial )?actor [^\n]+ as\n([\s\S]*?)^end$/gm))
      assert.doesNotMatch(body, /^  (?:let|val|var)\s/m, c.name);

  }
});

test('local writes and loop counters use explicit updates in the heap programs', () => {
  for (const c of cases) {
    // Only statement starts and for updates. Declarations, named arguments,
    // equality checks and writes through the sealed state have separate rules.
    for (const line of c.source) {
      const code = line.replace(/\/\/.*|"(?:\\.|[^"\\])*"/g, '');
      assert.doesNotMatch(code, /(?:^|[;{]|\b(?:do|else)\b)\s*[a-zA-Z_]\w*\s*(?:=(?!=|>)|\+\+|--)/, c.name + ' ' + line);
    }
  }
});

test('core cases keep to the syntax that every compiler accepts', () => {
  for (const c of cases.filter((c) => c.name.startsWith('core-'))) {
    const code = c.source.join('\n').replace(/\/\/.*|"(?:\\.|[^"\\])*"/g, '');
    for (const mail of code.matchAll(/ActorMail<(\w+)>/g)) assert.equal(mail[1], 'int', c.name);
    assert.doesNotMatch(code, /\bif\b[^\n]*\{|\bto_string\b|\bprocess\.|%|\bclass\b|\benum\b/, c.name);
    if (/critical-read/.test(code)) assert.match(code, /using state\.read/, c.name);
    if (/critical-write/.test(code)) assert.match(code, /state\.write/, c.name);
  }
});

function runWith(change) {
  const dir = mkdtempSync(join(tmpdir(), 'atto-actor-heap-adapter-'));
  try {
    writeFileSync(join(dir, 'adapter.mjs'), `import { readFileSync } from 'node:fs';
      const { cases } = JSON.parse(readFileSync(${JSON.stringify(join(root, 'cases.json'))}, 'utf8'));
      export default async () => async ({ source, name }) => {
        const c = cases.find((c) => c.name === name);
        if (readFileSync(source, 'utf8') !== c.source.join('\\n') + '\\n') throw new Error('wrong source');
        const lines = c.repeat ? Array(c.repeat.times).fill(c.repeat.line) : [...c.stdout];
        const done = { result: c.result, stdout: '', stderr: '' };
        let built = { status: 'built', run: async () => ({ ...done, stdout: lines.map((l) => l + '\\n').join('') }) };
        ${change}
        return built;
      };`);
    return spawnSync(process.execPath, [join(root, 'run.mjs'), '--rounds', '2', join(dir, 'adapter.mjs')], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const summary = (done) => [done.status, /(\d+) passed, (\d+) failed, (\d+) not executed/.exec(done.stdout).slice(1).map(Number)];

test('the runner accepts the right output', () => {
  assert.deepEqual(summary(runWith('')), [0, [31, 0, 0]]);
});

test('a wrong line, a missing line and a wrong result are failures', () => {
  for (const change of ["if (name === 'core-text-state') lines[0] += '!';", "if (name === 'core-many-actors') lines.pop();",
    "if (name === 'core-scalar-state') done.result = 0;"]) {
    assert.deepEqual(summary(runWith(change)), [1, [30, 1, 0]], change);
  }
});

test('order counts only where actors take turns in a fixed order', () => {
  assert.deepEqual(summary(runWith("if (c.order === 'any') lines.reverse();")), [0, [31, 0, 0]]);
  assert.deepEqual(summary(runWith("if (name === 'text-state') lines.reverse();")), [1, [30, 1, 0]]);
});

test('a program that the compiler refuses is not executed, and not a pass', () => {
  assert.deepEqual(summary(runWith("if (name === 'enum-mail') built = { status: 'rejected', text: 'E_UNSUPPORTED' };")), [2, [30, 0, 1]]);
});

test('an adapter that throws is a failure', () => {
  assert.deepEqual(summary(runWith("if (name === 'enum-mail') throw new Error('link failed');")), [1, [30, 1, 0]]);
});
