// Synthetic connected constant-import fanout; only Rust's bounded import syntax inspected. No compiler execution.
export function module_graph(count, seed) {
  if (!Number.isSafeInteger(count) || count < 2 || count > 10000 ||
      !Number.isSafeInteger(seed) || seed < 1 || seed > 0xffffffff) throw RangeError('graph bounds');
  const files = [{path:'config.atto',source:`define pub const int shared_value = ${seed % 100};\n`}];
  const entries = [];
  for (let i=0;i<count-1;i++) {
    const path = `entry_${String(i).padStart(5,'0')}.atto`;
    const offset=i%20;
    files.push({path,source:`import const shared_value from "./config.atto"; pub fnc main(): int { return shared_value + ${offset}; }\n`});
    entries.push({path,depends_on:['config.atto'],expected:seed%100+offset});
  }
  return {files,entries,profile:'relative_constant_import_fanout_v1',execution:'not_executed'};
}
