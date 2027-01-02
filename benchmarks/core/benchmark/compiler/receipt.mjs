// Validate paired observations before calculating timing ratios.
const sha = /^[0-9a-f]{40}$/;
const digest = /^[0-9a-f]{64}$/;
const phases = new Set(['compile-only', 'link-only', 'compile-and-link', 'compile-and-run', 'run-only']);
const modes = new Set(['jvm', 'native-aot', 'native', 'jit', 'wasm', 'js']);
const matches = (pattern, value) => typeof value === 'string' && pattern.test(value);
const positive = x => Number.isFinite(x) && x > 0;
function need(ok, message) { if (!ok) throw new Error(message); }
export function compareReceipts(a, b) {
  for (const r of [a, b]) {
    need(r && r.schema === 2, 'unsupported schema');
    need(matches(sha, r.compiler_tree) && matches(digest, r.source_digest), 'invalid source/compiler identity');
    need(matches(digest, r.output_digest) && matches(digest, r.profile_digest), 'invalid output/profile identity');
    need(matches(digest, r.environment_digest) && matches(digest, r.flags_digest), 'invalid environment/flags identity');
    need(phases.has(r.phase) && r.rss_metric === 'process-tree-peak-rss', 'missing or incompatible measurement scope');
    need(modes.has(r.mode) && ['cold', 'warm'].includes(r.session), 'invalid execution mode');
    need(r.outcome === 'passed' && r.executed === true && r.exit_code === 0, 'unexecuted or unsuccessful sample');
    need(positive(r.elapsed_ns) && Number.isSafeInteger(r.elapsed_ns), 'invalid duration');
    need(positive(r.peak_rss_bytes) && Number.isSafeInteger(r.peak_rss_bytes), 'invalid RSS');
  }
  for (const key of ['source_digest', 'output_digest', 'profile_digest', 'environment_digest', 'flags_digest', 'session', 'phase', 'rss_metric']) {
    need(a[key] === b[key], `incomparable ${key}`);
  }
  return Object.freeze({time_ratio: a.elapsed_ns / b.elapsed_ns, rss_ratio: a.peak_rss_bytes / b.peak_rss_bytes});
}
