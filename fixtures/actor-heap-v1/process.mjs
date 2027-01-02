// Helpers for the adapters: run one program, and let one task go before the rest.
import { execFile } from 'node:child_process';

export const execute = (command, args, options = {}) => new Promise((done, fail) => {
  const child = execFile(command, args, { encoding: 'utf8', timeout: 180_000, maxBuffer: 1 << 26, ...options }, (error, stdout, stderr) => {
    if (error && typeof error.code !== 'number') return fail(error.killed ? new Error(`${command} took too long: ${String(stderr).slice(0, 200)}`) : error);
    done({ result: error ? error.code : 0, stdout, stderr });
  });
  child.stdin.end();
});

export function once() {
  let first;
  return async (task) => {
    if (first) { await first; return task(); }
    first = task();
    return first;
  };
}
