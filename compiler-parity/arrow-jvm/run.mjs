// Run after building the selected Maven project. Each run owns its output.
import {xorGuests} from '../../bin/xor-guests-v2.mjs';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter, join, resolve} from 'node:path';

const [backend, project] = process.argv.slice(2);
assert.ok(['java', 'graal'].includes(backend));
const direct = backend === 'java';
const contract = JSON.parse(readFileSync(new URL('../../contracts/arrow-borrow-v1.json', import.meta.url)));
const evidence = JSON.parse(readFileSync(new URL('../../evidence/arrow-borrow-v1.json', import.meta.url)));
// The split frontends use the same two documented diagnostic spellings.
const categories = {...evidence.categories, ...evidence.backends.java.category_codes};
assert.equal(categories['read-only-loan'], 'E_MUTABILITY');
assert.equal(categories['field-needs-take-or-copy'], 'E_MOVE_UNPROVEN');
assert.equal(categories.lifetime, 'E_LIFETIME');
assert.equal(contract.schema, 'atto.arrow-borrow.target.v1');
const cases = contract.cases;
assert.equal(cases.length, 43);
assert.equal(new Set(cases.map(c => c.id)).size, 43);
assert.equal(cases.filter(c => c.kind === 'execute').length, 28);
const xor = xorGuests().map(c => ({...c, kind: 'execute', expected: 42}));
assert.equal(xor.length, 12);
const scratch = mkdtempSync(join(tmpdir(), 'atto-arrow-'));
const read = path => readFileSync(path, 'utf8');
const out = resolve(project, 'target/classes');
const cp = (...parts) => parts.join(delimiter);
const compiler = cp(scratch, out, read(resolve(project, 'target/arrow-classpath')).trim());
const runner = direct ? 'Direct' : 'Truffle';
const run = (program, args) => execFileSync(program, args, {
  cwd: scratch, encoding: 'utf8', timeout: 120000, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'inherit']
});
try {
  const rows = [...cases, ...xor].map(({id, kind, expected, source}) => {
    assert.match(id, /^[a-z][a-z0-9-]*$/);
    assert.ok(['execute', 'reject'].includes(kind));
    const result = kind === 'execute' ? expected : categories[expected];
    if (kind === 'execute') assert.ok(Number.isSafeInteger(result));
    else assert.match(result, /^E_[A-Z_]+$/);
    writeFileSync(join(scratch, id + '.atto'), source, {flag: 'wx'});
    return [id, String(result)];
  });
  writeFileSync(join(scratch, 'cases.tsv'), rows.map(row => row.join('\t')).join('\n') + '\n');
  const sources = [runner, ...(direct ? ['Result'] : [])].map(name => join(import.meta.dirname, name + '.java'));
  run('javac', ['-proc:none', '-cp', compiler, '-d', scratch, ...sources]);
  run('java', ['--enable-native-access=ALL-UNNAMED', '-Dores.runtime.carriers=native',
    '-Djava.library.path=' + resolve(project, 'target/native'), '-cp', compiler, runner, scratch]);
  for (const [id, expected] of rows) {
    const path = join(scratch, id);
    if (expected.startsWith('E_')) {
      assert.equal(read(path + '.denied'), expected, id);
      continue;
    }
    const actual = direct
      ? run('java', ['-Xint', '-cp', cp(path, out, scratch), 'Result', read(path + '.entry')])
      : read(path + '.actual');
    assert.equal(actual, expected, id);
  }
  console.log(JSON.stringify({profile: direct ? 'java/jvm' : 'graal/truffle', arrowExecuted: 28, arrowDenied: 15, xorRoundTrips: xor.length}));
} finally {
  rmSync(scratch, {recursive: true, force: true});
}
