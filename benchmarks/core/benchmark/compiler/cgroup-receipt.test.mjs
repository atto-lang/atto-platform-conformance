import { summarize_cgroup } from './cgroup-receipt.mjs';
function verify_cgroup(summarize) {
  const base={identity:'dev:inode',memory_events:'max 0\noom 0\noom_kill 0\n',cpu_stat:'usage_usec 0\n',cgroup_events:'populated 0\n',memory_peak:'0\n'};
  const end={...base,memory_peak:'1048576\n',cpu_stat:'usage_usec 1500\n'};
  let n=0;const check=(v)=>{if(!v)throw Error('assertion failed');n++};
  const reject=(a,b)=>{let failed=false;try{summarize(a,b)}catch{failed=true}check(failed)};
  const r=summarize(base,end);check(r.peak_charged_bytes==='1048576');check(r.cpu_usage_usec==='1500');check(r.eligible_for_review);check(r.peak_rss_bytes===null&&!r.authenticated);
  for(const key of ['max','oom','oom_kill'])check(!summarize(base,{...end,memory_events:end.memory_events.replace(key+' 0',key+' 1')}).eligible_for_review);
  for(const patch of [{identity:'different'},{memory_peak:'0'},{memory_peak:'-1'},{memory_peak:'18446744073709551616'},{memory_peak:'1e6'},{memory_peak:'0001'},{cpu_stat:'usage_usec 0'},{cpu_stat:'user_usec 10'},{cpu_stat:'usage_usec 1\nusage_usec 2'},{memory_events:'oom 0\nmax 0'},{cgroup_events:'populated 1'},{cgroup_events:'populated 2'},{memory_events:'max 0\noom 0\noom_kill -1'}])reject(base,{...end,...patch});
  for(const patch of [{memory_peak:'1'},{cpu_stat:'usage_usec 1'},{memory_events:'max 1\noom 0\noom_kill 0'},{cgroup_events:'populated 1'}])reject({...base,...patch},end);
  return n;
}
console.log('passed assertions:',verify_cgroup(summarize_cgroup));
