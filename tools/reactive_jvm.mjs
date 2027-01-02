// Run from the compiler checkout after Maven compile and dependency:build-classpath.
// Keep the generated inventory identical to the independent reactive_signals loader.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const spec = 'a37ca67490aa21c9ea5ccad0811dcfed49fb30c8';
const [mode, root, flag, ...extra] = process.argv.slice(2);
assert(['inventory', 'direct', 'truffle', 'truffle-native', 'truffle-hybrid'].includes(mode));
assert(root && !extra.length && (flag === undefined || (mode === 'direct' && flag === '--native-image')));

function run(args, timeout = 40000) {
  const result = spawnSync(args[0], args.slice(1), { encoding: 'utf8', timeout });
  if (result.error) throw result.error;
  assert.equal(result.signal, null, args[0] + ' terminated by ' + result.signal);
  return result;
}

function checked(args, timeout) {
  const out = run(args, timeout);
  assert.equal(out.status, 0, [args[0], out.stdout, out.stderr].join('\n'));
  return out.stdout;
}

function inventory() {
  const read = file => checked(['git', '-C', root, 'show', spec + ':conformance/' + file]);
  const all = [];
  const ids = new Set();
  for (const family of ['main', 'switch', 'multi', 'diamond', 'branch', 'text', 'scope', 'loan', 'projection']) {
    const prefix = family === 'main' ? '' : family + '-';
    const matrix = JSON.parse(read('reactive-' + prefix + 'variants-v1.json'));
    assert.equal(matrix.fixture, 'reactive-' + family + '.atto');
    const base = read(matrix.fixture);
    for (const variant of [{ id: 'base', result: 42 }, ...matrix.cases]) {
      const id = family + '/' + variant.id;
      assert(!ids.has(id), id);
      ids.add(id);
      let source = base;
      for (const [from, to] of variant.replace ?? []) {
        assert(from && source.split(from).length === 2, id);
        source = source.replace(from, () => to);
      }
      const reject = variant.reject ?? false;
      assert.equal(typeof reject, 'boolean');
      assert.equal(reject, !Object.hasOwn(variant, 'result'));
      if (!reject) assert(Number.isSafeInteger(variant.result), id);
      all.push({ id, source, expected: reject ? 'reject' : variant.result });
    }
  }
  assert.equal(all.length, 150);
  const projection = read('reactive-projection.atto');
  assert.equal(projection.split('n + 21').length, 2);
  for (const [op, label] of [['+', 'addition'], ['*', 'multiplication']]) {
    all.push({ id: 'overflow/' + label, expected: 'overflow',
      source: projection.replace('n + 21', 'n ' + op + ' 9223372036854775807') });
  }
  return all;
}

function compile(work, cp, paths) {
  checked(['javac', '-proc:none', '-cp', cp, '-d', work, join(here, 'CompileSignals.java')]);
  checked(['java', '--enable-native-access=ALL-UNNAMED', '-cp', work + ':' + cp,
    'CompileSignals', ...paths], 300000);
}

function direct(work, path, expected) {
  const classes = path + '.classes';
  const main = path + '.main';
  const diagnostic = path + '.diagnostic';
  if (existsSync(diagnostic)) {
    assert(!existsSync(main) && !existsSync(classes), path);
    return { status: 3, stderr: readFileSync(diagnostic, 'utf8'), stdout: '' };
  }
  assert.notEqual(expected, 'reject', 'unexpected admission of ' + path);
  const jar = join(work, 'signal.jar');
  checked(['jar', '--create', '--file', jar, '--main-class', readFileSync(main, 'utf8'),
    '-C', classes, '.', '-C', 'target/classes', 'dev/oreslang/runtime']);
  const first = run(['java', '-Xint', '-Xverify:all', '-jar', jar]);
  const second = run(['java', '-Xverify:all', '-jar', jar]);
  assert.equal(first.status, second.status, path);
  assert.equal(first.stdout, second.stdout, path);
  if (expected === 'overflow') assert.match(second.stderr, /ORES_I64_OVERFLOW/);
  return first;
}

function execute(work, suite) {
  const revision = checked(['git', 'rev-parse', 'HEAD']).trim();
  checked(['git', 'diff', '--quiet', 'HEAD']);
  for (const layer of ['core', 'alloc', 'std']) {
    const file = join(here, '..', 'fixtures', 'reactive-layers', layer + '.atto');
    suite.push({ id: 'library/' + layer, source: readFileSync(file, 'utf8'), expected: 42 });
  }
  const paths = suite.map(({ source }, i) => {
    const path = join(work, 'guest' + i + '.atto');
    writeFileSync(path, source);
    return path;
  });
  let launcher;
  if (mode === 'direct' || mode === 'truffle') {
    const cp = 'target/classes:' + readFileSync('target/shared-stdlib-classpath', 'utf8').trim();
    if (mode === 'direct') compile(work, cp, paths);
    else launcher = ['java', '--enable-native-access=ALL-UNNAMED', '-Dtruffle.UseFallbackRuntime=true',
      '-Dpolyglot.engine.WarnInterpreterOnly=false', '-cp', cp, 'dev.oreslang.launcher.OresMain', '--mode=aot'];
  } else {
    const profile = mode === 'truffle-native' ? 'aot' : 'hybrid';
    launcher = ['target/ores-' + profile, '--mode=' + profile, '--platform=linux'];
  }
  for (const [i, { id, expected, source }] of suite.entries()) {
    const guest = mode === 'direct' ? direct(work, paths[i], expected) : run([...launcher, paths[i]]);
    const context = [id, expected, guest.status, guest.stderr.slice(-900)].join(' ');
    assert.equal(guest.stdout, '', context);
    if (expected === 'reject') {
      const marker = id === 'main/separator' ? 'malformed integer separator' : 'E_REACTIVE_INT';
      assert.equal(guest.status, mode === 'direct' ? 3 : 1, context);
      assert(guest.stderr.includes(marker), context);
    } else if (expected === 'overflow') {
      assert.equal(guest.status, 1, context);
      assert.match(guest.stderr, /ORES_I64_OVERFLOW/, context);
    } else {
      assert(Number.isSafeInteger(expected) && expected >= 0 && expected < 126, id);
      assert.equal(guest.status, expected, context);
    }
    console.log(JSON.stringify({ case: id, mode, revision, spec,
      source: createHash('sha256').update(source).digest('hex'), outcome: expected, status: guest.status }));
    if (flag && id === 'diamond/base') {
      const executable = join(work, 'diamond');
      checked(['native-image', '--no-fallback', '-Ob', '-jar', join(work, 'signal.jar'), '-o', executable], 480000);
      const native = run([executable]);
      assert.equal(native.status, 42, native.stderr);
      assert.equal(native.stdout, '');
      console.log('direct Native Image diamond returned 42');
    }
  }
  console.log(mode, '150 corpus cases, 2 overflows and 3 linked library guests passed');
}

const suite = inventory();
if (mode === 'inventory') console.log(JSON.stringify(suite));
else {
  const work = mkdtempSync(resolve('target', 'signals-'));
  try { execute(work, suite); }
  finally { rmSync(work, { recursive: true, force: true }); }
}
