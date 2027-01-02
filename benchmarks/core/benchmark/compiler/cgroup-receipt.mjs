// Unauthenticated snapshot validator, not a cgroup launcher or RSS measurement.
export function summarize_cgroup(before, after) {
  const max = (1n << 64n) - 1n;
  const count = text => {
    if (typeof text !== 'string' || !/^(0|[1-9][0-9]{0,19})\n?$/.test(text)) throw new Error('invalid counter');
    const v = BigInt(text.trim());
    if (v > max) throw new Error('counter overflow');
    return v;
  };
  const fields = (text, keys) => {
    if (typeof text !== 'string' || text.length > 4096) throw new Error('invalid fields');
    const result = new Map();
    for (const line of text.trim().split('\n')) {
      const m = /^([a-z_]+) ([0-9]+)$/.exec(line);
      if (!m || result.has(m[1])) throw new Error('invalid or duplicate field');
      result.set(m[1], count(m[2]));
    }
    for (const key of keys) if (!result.has(key)) throw new Error('missing ' + key);
    return result;
  };
  if (!before || !after || typeof before.identity !== 'string' || !before.identity ||
      before.identity !== after.identity) throw new Error('cgroup identity changed');
  const required = ['oom','oom_kill','max'];
  const a = fields(before.memory_events, required), b = fields(after.memory_events, required);
  const ca = fields(before.cpu_stat, ['usage_usec']), cb = fields(after.cpu_stat, ['usage_usec']);
  const pa = fields(before.cgroup_events, ['populated']), pb = fields(after.cgroup_events, ['populated']);
  if (pa.get('populated') !== 0n || pb.get('populated') !== 0n) throw new Error('nonempty group');
  // Only a new, dedicated group with zero baseline is supported. These
  // values cannot authenticate exclusive ownership or runner admission.
  if (count(before.memory_peak) !== 0n || ca.get('usage_usec') !== 0n ||
      required.some(k => a.get(k) !== 0n)) throw new Error('nonfresh baseline');
  const peak = count(after.memory_peak), cpu = cb.get('usage_usec');
  if (peak === 0n || cpu === 0n) throw new Error('no recorded resource use');
  return {metric:'cgroup_v2_charged_memory_peak', peak_charged_bytes:peak.toString(),
    cpu_usage_usec:cpu.toString(), memory_limit_events:b.get('max').toString(),
    oom_events:b.get('oom').toString(), oom_kill_events:b.get('oom_kill').toString(),
    eligible_for_review:required.every(k => b.get(k) === 0n),
    peak_rss_bytes:null, authenticated:false};
}
