// Compare normalized same-backend observations; no provenance authentication.
export function compare_worker_reports(reports) {
  if (!Array.isArray(reports)||reports.length!==4) throw Error('four worker profiles required');
  const sorted=[...reports].sort((a,b)=>a?.workers-b?.workers);
  const baseline=sorted[0];
  for(let i=0;i<4;i++){
    const r=sorted[i];
    if(!r||r.workers!==[1,2,4,8][i]||!['java','rust-wasm','llvm-native'].includes(r.mode)||
      r.mode!==baseline.mode||r.scope!=='local_scalar_pilot'||r.workload!=='generated'||
      !Number.isInteger(r.seed)||r.seed<1||r.seed>0xffffffff||r.seed!==baseline.seed||
      r.authenticated!==false||r.performance_comparable!==false||
      !Number.isInteger(r.case_count)||r.case_count<8||r.case_count>10000||
      r.case_count!==baseline.case_count||!Array.isArray(r.results)||r.results.length!==r.case_count)
      throw Error('profile or census mismatch');
    const ids=new Set();
    for(let j=0;j<r.results.length;j++){
      const a=baseline.results[j],b=r.results[j];
      if(!a||!b||typeof b.id!=='string'||!/^[a-z0-9_]{1,64}$/.test(b.id)||ids.has(b.id)||
         b.id!==a.id||typeof b.source_digest!=='string'||!/^[a-f0-9]{64}$/.test(b.source_digest)||
         b.source_digest!==a.source_digest||!Number.isInteger(b.expected)||b.expected<0||b.expected>127||
         b.expected!==a.expected||b.actual!==b.expected||b.actual!==a.actual||
         (r.mode==='java'?b.artifact_digest!==null:typeof b.artifact_digest!=='string'||!/^[a-f0-9]{64}$/.test(b.artifact_digest))||
         b.artifact_digest!==a.artifact_digest)throw Error('nondeterministic or invalid case observation');
      ids.add(b.id);
    }
  }
  return {observation_agreement:true,artifact_agreement:baseline.mode==='java'?'not_observed':true,
    case_count:baseline.case_count,workers:[1,2,4,8],authenticated:false,
    compiler_determinism:'not_verified',performance_comparable:false};
}
