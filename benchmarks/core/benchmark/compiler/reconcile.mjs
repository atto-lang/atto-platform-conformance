// Pure comparison of local scalar observations; never authenticates execution.
const modes = ['java', 'rust-wasm', 'llvm-native'];
const digest = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);
const duration = x => Number.isSafeInteger(x) && x > 0;
function need(ok, why) { if (!ok) throw Error(why); }
export function reconcile(manifest, reports) {
  need(manifest && ['fixed','generated'].includes(manifest.workload), 'workload');
  need(manifest.workload === 'fixed' ? manifest.seed === null : Number.isInteger(manifest.seed) && manifest.seed >= 1 && manifest.seed <= 0xffffffff, 'seed');
  need(Array.isArray(manifest.cases) && manifest.cases.length >= 1 && manifest.cases.length <= 10000, 'manifest count');
  const seen = new Set();
  for (const c of manifest.cases) {
    need(c && typeof c.id === 'string' && /^[a-z0-9_]{1,64}$/.test(c.id) && !seen.has(c.id), 'case identity');
    seen.add(c.id);
    need(digest(c.source_digest) && Number.isInteger(c.expected) && c.expected >= 0 && c.expected <= 127, 'case expectation');
  }
  need(Array.isArray(reports) && reports.length === modes.length, 'required backend census');
  const admitted = new Set();
  for (const r of reports) {
    need(r && modes.includes(r.mode) && !admitted.has(r.mode), 'backend identity');
    admitted.add(r.mode);
    need(r.scope === 'local_scalar_pilot' && r.authenticated === false && r.performance_comparable === false, 'evidence scope');
    need(r.workload === manifest.workload && r.seed === manifest.seed && r.case_count === manifest.cases.length, 'workload identity');
    need(Array.isArray(r.results) && r.results.length === manifest.cases.length, 'case census');
    for (let i = 0; i < manifest.cases.length; i++) {
      const c = manifest.cases[i], v = r.results[i];
      need(v && v.id === c.id && v.source_digest === c.source_digest, 'source/order mismatch');
      need(v.expected === c.expected && v.actual === c.expected, 'result mismatch');
      need(duration(v.guest_elapsed_ns), 'guest duration');
      need(r.mode === 'java' ? v.artifact_digest === null && v.compile_elapsed_ns === null : digest(v.artifact_digest) && duration(v.compile_elapsed_ns), 'artifact or compile timing');
    }
  }
  return { observation_agreement:true, case_count:manifest.cases.length, observations:manifest.cases.length*modes.length, authenticated:false, compiler_parity:'not_verified', performance_comparable:false };
}
