import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {run_parallel,merge_shards} from './parallel-pilot.mjs';

test('real worker threads produce identical ordered host-only observations at 1/2/4/8 workers',async()=>{
  const root=mkdtempSync(join(tmpdir(),'atto-parallel-host-'));
  try {
    const launcher=join(root,'fixture-launcher');
    // This evaluates only the generated arithmetic fixture; not an Atto compiler.
    writeFileSync(launcher,'#!/usr/bin/env node\nconst s=require("node:fs").readFileSync(process.argv[2],"utf8");\nconst m=/return \\((\\d+) \\+ (\\d+)\\) \\* (\\d+);/.exec(s);\nif(!m)process.exit(1);\nprocess.exit((Number(m[1])+Number(m[2]))*Number(m[3]));\n',{mode:0o700});
    let baseline;
    for(const workers of [1,2,4,8]) {
      const report=await run_parallel('java',launcher,16,42,workers,30000);
      assert.equal(report.case_count,16);
      assert.equal(report.workers,workers);
      assert.equal(report.authenticated,false);
      const projection=report.results.map(({id,source_digest,expected,actual})=>({id,source_digest,expected,actual}));
      if(baseline)assert.deepEqual(projection,baseline);else baseline=projection;
    }
  } finally {rmSync(root,{recursive:true,force:true});}
});
test('failed workers never yield a complete report',async()=>{
  await assert.rejects(run_parallel('java','/bin/false',8,42,2));
  await assert.rejects(run_parallel('java','/bin/true',8,42,3));
  await assert.rejects(run_parallel('java','/bin/true',2,42,4));
  assert.throws(()=>merge_shards('java',8,42,2,[]));
});
