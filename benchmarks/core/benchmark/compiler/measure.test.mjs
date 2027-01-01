import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { measure_command } from './measure.mjs';
const run = (source, options) => measure_command(process.execPath, ['-e', source], options);
test('actual process output and elapsed time', () => {
  const r = run("process.stdout.write('42')");
  assert.equal(r.outcome, 'exited_zero');
  assert.equal(r.exit_code, 0);
  assert.equal(r.stdout_digest, createHash('sha256').update('42').digest('hex'));
  assert.ok(r.elapsed_ns > 0);
  assert.equal(r.peak_rss_bytes, null);
});
test('nonzero exit remains failure', () => assert.equal(run('process.exit(7)').outcome, 'nonzero_exit'));
test('timeout is distinct', () => assert.equal(run('setInterval(()=>{},1000)', {timeout_ms:100}).outcome, 'timeout'));
test('output bound is distinct', () => assert.equal(run("process.stdout.write('x'.repeat(100000))", {max_output_bytes:128}).outcome, 'output_limit'));
test('missing executable is not an executed pass', () => assert.equal(measure_command('/nonexistent/atto-test-executable', []).outcome, 'measurement_error'));
test('invalid arguments rejected', () => {
  assert.throws(() => measure_command('node', []), RangeError);
  assert.throws(() => run('', {timeout_ms:0}), RangeError);
  assert.throws(() => run('', {max_output_bytes:1048577}), RangeError);
});
