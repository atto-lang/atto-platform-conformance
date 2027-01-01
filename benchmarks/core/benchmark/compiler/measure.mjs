import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';

// Trusted local executable only. No shell, no artifact or process-tree proof.
export function measure_command(executable, args, { timeout_ms = 5000, max_output_bytes = 65536 } = {}) {
  if (typeof executable !== 'string' || !isAbsolute(executable) || !Array.isArray(args) ||
      args.length > 256 || args.some(a => typeof a !== 'string' || a.includes('\0') || a.length > 65536) ||
      !Number.isSafeInteger(timeout_ms) || timeout_ms < 1 || timeout_ms > 120000 ||
      !Number.isSafeInteger(max_output_bytes) || max_output_bytes < 1 || max_output_bytes > 1048576)
    throw new RangeError('invalid measurement request');
  const start = process.hrtime.bigint();
  const run = spawnSync(executable, args, {
    shell: false, timeout: timeout_ms, maxBuffer: max_output_bytes,
    killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  const elapsed_ns = Number(process.hrtime.bigint() - start);
  const outcome = run.error ? (run.error.code === 'ETIMEDOUT' ? 'timeout' :
    run.error.code === 'ENOBUFS' ? 'output_limit' : 'measurement_error') :
    run.signal ? 'signaled' : run.status === 0 ? 'exited_zero' : 'nonzero_exit';
  const hash = bytes => Buffer.isBuffer(bytes) ? createHash('sha256').update(bytes).digest('hex') : null;
  return { outcome, elapsed_ns, exit_code: run.status, signal: run.signal,
    stdout_digest: hash(run.stdout), stderr_digest: hash(run.stderr),
    error_code: run.error?.code ?? null, peak_rss_bytes: null };
}
