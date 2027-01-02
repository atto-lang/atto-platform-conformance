// Standalone scalar workloads, not a package/module graph or compiler proof.
export function generate_corpus(count, seed, {exit_safe = false} = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 10000) throw new RangeError('file count');
  if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) throw new RangeError('seed');
  if (typeof exit_safe !== 'boolean') throw new RangeError('exit_safe');
  let state = seed >>> 0;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  const files = [];
  for (let i = 0; i < count; i++) {
    const a = next() % (exit_safe ? 16 : 1000), b = next() % (exit_safe ? 16 : 1000), c = next() % (exit_safe ? 5 : 100);
    files.push({path: 'scalar_' + String(i).padStart(5, '0') + '.atto',
      source: `pub fnc main(): int { return (${a} + ${b}) * ${c}; }\n`,
      expected: (a + b) * c});
  }
  return files;
}
