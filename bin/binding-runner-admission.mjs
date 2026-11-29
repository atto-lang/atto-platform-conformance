// Shared fail-closed admission rules for the binding/const guest runner.
export function validateCases(cases) {
  if (!Array.isArray(cases) || cases.length === 0) throw new Error('empty or invalid required_cases');
  const ids = new Set(), paths = new Set();
  for (const c of cases) {
    if (!c || typeof c.id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(c.id) ||
        typeof c.path !== 'string' || !/^fixtures\/(?:[A-Za-z0-9_-]+\/)+[A-Za-z0-9_-]+\.atto$/.test(c.path) ||
        ids.has(c.id) || paths.has(c.path)) throw new Error('invalid or duplicate case identity');
    ids.add(c.id); paths.add(c.path);
    if (c.kind === 'pass') {
      if (!Number.isSafeInteger(c.expected_exit) || 'expected_error' in c) throw new Error('invalid pass oracle');
    } else if (c.kind === 'fail') {
      if (typeof c.expected_error !== 'string' || !/^E_[A-Z0-9_]+$/.test(c.expected_error) || 'expected_exit' in c)
        throw new Error('invalid reject oracle');
    } else throw new Error('unknown case kind');
  }
}
export function requireNormalExit(run) {
  if (run.error) throw run.error;
  if (run.signal || !Number.isInteger(run.status)) throw new Error('compiler did not exit normally');
}
export function hasDiagnostic(stderr, code) {
  // Do not mistake E_CONST_OVERFLOW for E_CONST or a larger identifier for the code.
  return (stderr || '').split(/[^A-Za-z0-9_]+/).includes(code);
}
