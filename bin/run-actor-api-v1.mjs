// Exercise real compiler binaries against the same request/reply sources.
// The caller builds the compilers. Receipts distinguish the checkout and
// binary hashes, without attesting how those binaries were built.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const [backend, checkout, executable, runtime] = process.argv.slice(2);
const fixtures = fileURLToPath(new URL('../fixtures/actor-api-v1/', import.meta.url));
const positive = ['typed-ask', 'correlated', 'stopped', 'deadline', 'mailbox', 'timers', 'timer-after', 'timer-periodic', 'timer-idle', 'pipe-self', 'watch', 'directory', 'behavior', 'supervisor-child'];
const negative = ['reject-bare-handler', 'reject-request-type', 'reject-reply-type',
  'reject-timeout-type', 'reject-timeout-positional', 'reject-mailbox-zero', 'reject-mailbox-drop',
  'reject-mailbox-duplicate', 'reject-mailbox-type', 'reject-timer-type', 'reject-timer-name', 'reject-pipe-source', 'reject-pipe-mail', 'reject-watch-arity', 'reject-directory-type', 'reject-behavior-type', 'reject-behavior-family', 'reject-supervisor-child', 'reject-policy-parens'];
const recovery = process.env.ATTO_SUPERVISOR_RECOVERY === '1';
const extra = ['supervisor-budget', 'supervisor-expiry', 'supervisor-siblings', 'supervisor-group', 'supervisor-suffix', 'supervisor-group-cycles', 'supervisor-suffix-cycles'];
const shared = ['supervisor-temporary', 'supervisor-escalation', 'supervisor-independent'];
positive.push(...shared);
negative.push('reject-supervisor-status');
const names = recovery && backend !== 'java'
  ? [...shared, 'reject-supervisor-status', ...extra] : [...positive, ...negative];
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const work = realpathSync(mkdtempSync(join(tmpdir(), 'atto-ask-')));
function run(bin, args, cwd = checkout, options = {}) {
  const result = spawnSync(bin, args, { cwd, timeout: 3600000, maxBuffer: 64 << 20, ...options });
  if (result.error) throw result.error;
  assert.equal(result.signal, null);
  return result;
}
function success(result, expected = 0) {
  assert.equal(result.status, expected, String(result.stderr).slice(-2000) + String(result.stdout).slice(-500));
  return String(result.stdout).trim();
}
function source(root) {
  const git = (...args) => success(run('git', args, root));
  return { commit: git('rev-parse', 'HEAD'), tree: git('rev-parse', 'HEAD^{tree}'), dirty: !!git('status', '--porcelain') };
}
const report = { backend, compiler: source(checkout), fixtures: source(fixtures), cases: [] };
const input = name => join(fixtures, name + '.atto');
const hashes = Object.fromEntries(names.map(name => [name, digest(input(name))]));
function java() {
  for (const name of names) {
    assert.equal(digest(join(checkout, 'src/test/resources/actor-api-v1', name + '.atto')), hashes[name]);
  }
  const suite = 'dev.oreslang.runtime.SourceTypedActorRequestGuestTest';
  const xml = join(checkout, 'target/surefire-reports/TEST-' + suite + '.xml');
  rmSync(xml, { force: true });
  const goal = process.env.ATTO_PRECOMPILED_JAVA === '1' ? 'surefire:test' : 'test';
  report.mavenGoal = goal;
  const replay = 'dev.oreslang.runtime.DeclarativeSupervisorTest';
  const traceReport = join(checkout, 'target/surefire-reports/TEST-' + replay + '.xml');
  if (recovery) rmSync(traceReport, { force: true });
  success(run('mvn', ['-B', '-q', '-Dtest=' + (recovery ? suite + ',' + replay : suite), goal]));
  if (recovery) {
    const root = join(checkout, 'src/test/resources/supervisor-recovery-v1');
    const traces = readFileSync(join(root, 'traces.tsv'), 'utf8').trim().split(/\r?\n/).slice(1);
    const replayXml = readFileSync(traceReport, 'utf8');
    assert.doesNotMatch(replayXml, /<(failure|error|skipped)\b/);
    report.siblingTest = 'siblingsShareRestartBudget';
    assert.ok(replayXml.includes('<testcase name="' + report.siblingTest + '"'));
    report.groupTests = ['group', 'suffix'].map((mode, i) => {
      const junit = 'transientGroups(String)[' + (i + 1) + ']';
      assert.ok(replayXml.includes('<testcase name="' + junit + '"'));
      return { mode, junit };
    });
    report.cycleTests = [1, 2].map(i => {
      const junit = 'repeatedGroupRecovery(String)[' + i + ']';
      assert.ok(replayXml.includes('<testcase name="' + junit + '"'));
      return junit;
    });
    report.replay = digest(traceReport);
    report.boundaries = ['single\t0,9999\t1\t2\t1\t1\tescalated', 'single\t0,10000\t1\t3\t1\t2\trunning'].map(row => {
      const position = traces.indexOf(row) + 1;
      assert.ok(position > 0);
      const junit = 'replay(String)[' + position + ']';
      assert.ok(replayXml.includes('<testcase name="' + junit + '"'));
      return { row, junit };
    });
  }
  const source = readFileSync(join(checkout, 'src/test/java/dev/oreslang/runtime/SourceTypedActorRequestGuestTest.java'), 'utf8');
  const result = readFileSync(xml, 'utf8');
  assert.doesNotMatch(result, /<(failure|error|skipped)\b/);
  for (const [cases, test] of [[positive, 'askAndReplyUseCorrelatedOwnedRequests'], [negative, 'refuseInvalidMail']]) {
    const found = [...result.matchAll(/<testcase name="([^"]+)"/g)].filter(match => match[1].startsWith(test));
    assert.equal(found.length, cases.length);
    // Surefire uses the parameter index even with a JUnit display name.
    const method = source.indexOf('void ' + test + '(String name)');
    assert.ok(method > 0);
    const annotation = source.slice(source.lastIndexOf('@org.junit.jupiter.params.provider.ValueSource', method), method);
    const parameters = [...annotation.matchAll(/"([a-z-]+)"/g)].map(match => match[1]);
    assert.deepEqual(parameters.toSorted(), cases.toSorted());
    for (const name of cases) {
      const junit = test + '(String)[' + (parameters.indexOf(name) + 1) + ']';
      assert.ok(found.some(match => match[1] === junit), 'missing ' + junit);
      report.cases.push({ name, sha256: hashes[name], junit });
    }
  }
  report.surefire = digest(xml);
  if (recovery) report.cases = report.cases.filter(c => shared.includes(c.name) || c.name === 'reject-supervisor-status');
}
function guest(name) {
  const path = input(name);
  const target = join(work, name);
  const object = target + '.o';
  const native = backend === 'llvm' || backend === 'cranelift';
  let compiled;
  if (backend === 'cranelift') {
    compiled = run(executable, ['emit-hosted-nominal-object-v1', path]);
    if (compiled.status === 0) writeFileSync(object, compiled.stdout);
  } else if (backend === 'llvm') {
    compiled = run(executable, ['--emit-nominal-llvm-v1', path, '-o', target + '.ll']);
  } else if (backend === 'rs') {
    compiled = run(executable, [path, '-o', target + '.wasm']);
  } else if (backend === 'net') {
    compiled = run('sh', ['scripts/compile-shared-program.sh', executable, runtime, path, target]);
  } else throw Error('expected java, rs, net, cranelift or llvm');
  const item = { name, sha256: hashes[name] };
  if (negative.includes(name)) {
    assert.ok(compiled.status > 0, name + ' compiled unexpectedly');
    const diagnostic = String(compiled.stderr).trim();
    assert.match(diagnostic, /E_NOMINAL_SOURCE|NET_NOMINAL_(ACTOR|TYPE|PARSE|SYNTAX)/i, name);
    if (name.startsWith('reject-behavior-')) assert.match(diagnostic, /E_ACTOR_BEHAVIOR/);
    if (name === 'reject-supervisor-child') assert.match(diagnostic, /E_SUPERVISOR_CHILD/);
    if (name === 'reject-policy-parens' || name === 'reject-supervisor-status') assert.match(diagnostic, /E_SUPERVISOR/);
    if (name === 'reject-directory-type') assert.match(diagnostic, /string|text/i);
    if (name === 'reject-watch-arity') assert.match(diagnostic, /E_ACTOR_WATCH/);
    if (name === 'reject-pipe-source') assert.match(diagnostic, /future/i);
    if (name === 'reject-pipe-mail') assert.match(diagnostic, /bool/i);
    if (name === 'reject-timer-type') assert.match(diagnostic, /bool|scalar mail/i);
    if (name === 'reject-timer-name') assert.match(diagnostic, /string|text/i);
    if (name === 'reject-mailbox-type') assert.match(diagnostic, /bool|message does not match/i);
    if (['reject-mailbox-zero', 'reject-mailbox-duplicate'].includes(name)) assert.match(diagnostic, /E_MAILBOX/);
    if (name === 'reject-mailbox-drop') assert.match(diagnostic, /reject|overflow/i);
    if (name === 'reject-timeout-type') assert.match(diagnostic, /bool/i);
    if (name === 'reject-timeout-positional') assert.match(diagnostic, /timeout_ms/);
    item.diagnostic = diagnostic.split('\n')[0];
  } else {
    success(compiled);
    if (backend === 'llvm') {
      success(run(process.env.CC || 'clang', ['-Wno-override-module', '-O1', '-c', target + '.ll', '-o', object]));
    }
    if (native) {
      success(run('bash', ['scripts/build-native-source-cli.sh', object, target], runtime));
      item.object = digest(object);
      item.binary = digest(join(target, 'native-cli'));
      item.exits = [1, 2, 4].map(n => {
        const result = run(join(target, 'native-cli'), ['--carriers', String(n), '--'], checkout, { timeout: 60000 });
        success(result, 42);
        return { carriers: n, exit: result.status };
      });
    } else {
      const wasm = backend === 'rs';
      item.binary = digest(target + (wasm ? '.wasm' : '.net/Program.dll'));
      item.output = wasm ? success(run(process.execPath, ['nominal/run.mjs', target + '.wasm'], checkout, { timeout: 60000 }))
                         : success(run(target, [], checkout, { timeout: 60000 }), 42);
      assert.equal(item.output, '42');
    }
  }
  report.cases.push(item);
}
try {
  if (backend === 'java') java();
  else {
    report.compilerBinary = digest(backend === 'net' ? join(executable, 'oresnet.dll') : executable);
    if (backend === 'net') {
      report.httpRuntime = digest(join(runtime, 'Ores.Net.Runtime.Http.dll'));
      report.compilerCore = digest(join(executable, 'Ores.Net.Compiler.Core.dll'));
    }
    if (backend === 'llvm' || backend === 'cranelift') report.runtime = source(runtime);
    for (const name of names) guest(name);
  }
  assert.deepEqual(source(checkout), report.compiler);
  assert.deepEqual(source(fixtures), report.fixtures);
  if (report.runtime) assert.deepEqual(source(runtime), report.runtime);
  for (const name of names) assert.equal(digest(input(name)), hashes[name]);
  console.log(JSON.stringify(report, null, 2));
} finally {
  rmSync(work, { recursive: true, force: true });
}
