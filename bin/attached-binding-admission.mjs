// Fixed corpus adapter: no empty/partial registry or unrelated source path.
export function validateAttachedContract(contract) {
  const ids = ['fixed-read','fixed-write','fixed-readonly-reject','let-readonly-reject',
    'let-mutable','fixed-mutable-copy','fixed-readonly-copy','fixed-replace-reject',
    'let-replace-gap','let-mut-replace-gap'];
  if (!contract || contract.schema !== 'attached-binding-attoc-v1' ||
      !/^[a-f0-9]{40}$/.test(contract.candidate_head ?? '') ||
      !Array.isArray(contract.required_cases) || contract.required_cases.length !== ids.length)
    throw Error('invalid attached-binding contract');
  const expected = new Set(ids);
  for (const c of contract.required_cases) {
    if (!c || !expected.delete(c.id) ||
        c.path !== 'fixtures/attached-binding-permissions-v1/' + c.id + '.atto' ||
        !/^[a-f0-9]{40}$/.test(c.source_blob ?? ''))
      throw Error('invalid attached-binding case identity');
    if (c.kind === 'pass') {
      if (!Number.isSafeInteger(c.expected_exit) || 'expected_error' in c)
        throw Error('invalid guest oracle');
    } else if (c.kind === 'fail') {
      if (!/^E_[A-Z0-9_]+$/.test(c.expected_error ?? '') || 'expected_exit' in c)
        throw Error('invalid reject oracle');
    } else throw Error('unknown attached-binding case kind');
  }
  if (expected.size) throw Error('missing attached-binding case');
}
