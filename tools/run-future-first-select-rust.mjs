// Run exact shared source bytes through an actual Rust attoc CLI and Wasm.
// This diagnostic deliberately does not promote the complete backend registry.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

export function classify(c, observed, control) {
  if (c.expect.exit !== undefined) {
    if (observed.kind === 'executed' && observed.value === c.expect.exit &&
        observed.panic === 0) return 'executed_expected_value';
    if (observed.kind === 'rejected') return 'positive_rejected';
    return 'positive_failed';
  }
  if (observed.kind !== 'rejected') return 'negative_not_rejected';
  if (control !== 'executed_expected_value') return 'unqualified_no_paired_control';
  // Diagnostics are collected verbatim but do not infer semantic equivalence
  // from a generic parser failure or an implementation-specific code.
  return 'rejected_needs_diagnostic_review';
}

export function runCorpus(compiler, registry) {
  assert.equal(registry.contract,'future-first-select-v1');
  assert.equal(registry.cases.length,12);
  const dir=mkdtempSync(join(tmpdir(),'atto-future-first-corpus-'));
  const observe = source => {
    const input=join(dir,'case.atto'), output=join(dir,'case.wasm');
    rmSync(output,{force:true});writeFileSync(input,source,'utf8');
    const r=spawnSync(compiler,[input,'-o',output],{encoding:'utf8',timeout:30000});
    assert.ifError(r.error);assert.equal(r.signal,null);
    if(r.status===1) {
      assert.ok(!existsSync(output),'rejection emitted output');
      assert.ok(r.stderr.trim(),'rejection lacked diagnostic');
      return {kind:'rejected',diagnostic:r.stderr.trim()};
    }
    assert.equal(r.status,0,'compiler invocation failure: '+r.stderr);
    const bytes=readFileSync(output);
    const mod=new WebAssembly.Module(bytes);
    const host={atto:{print_i64(){throw Error('unexpected output')},print_bool(){throw Error('unexpected output')},print_str(){throw Error('unexpected output')},print_newline(){throw Error('unexpected output')},print_f64(){throw Error('unexpected output')}}};
    for(const imp of WebAssembly.Module.imports(mod)){
      assert.equal(imp.module,'atto');assert.equal(imp.kind,'function');
      assert.ok(Object.hasOwn(host.atto,imp.name),'unexpected import '+imp.name);
    }
    const {exports:e}=new WebAssembly.Instance(mod,host);
    assert.equal(typeof e.main,'function');
    const value=e.main();
    assert.equal(typeof value,'bigint');
    assert.ok(value>=-2147483648n&&value<=2147483647n);
    return {kind:'executed',value:Number(value),panic:e.panic_code?Number(e.panic_code.value):0,
      guest_sha256:createHash('sha256').update(bytes).digest('hex')};
  };
  try {
    assert.deepEqual((({kind,value,panic})=>({kind,value,panic}))(observe('pub fnc main(): int { return 42; }')),
      {kind:'executed',value:42,panic:0});
    const result=registry.cases.map(c=>({id:c.id,paired_control:c.paired_control??null,
      source_sha256:createHash('sha256').update(c.source,'utf8').digest('hex'),
      observed:observe(c.source)}));
    const byId=new Map(result.map(r=>[r.id,r]));
    for(const c of registry.cases.filter(c=>c.expect.exit!==undefined)){
      const r=byId.get(c.id);r.status=classify(c,r.observed,null);
    }
    for(const c of registry.cases.filter(c=>c.expect.reject!==undefined)){
      const r=byId.get(c.id);r.status=classify(c,r.observed,byId.get(c.paired_control)?.status);
    }
    return {contract:registry.contract,scope:'exact-source-diagnostic-not-full-parity',cases:result};
  } finally {rmSync(dir,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const cli=process.argv[2];assert.ok(cli,'usage: node tools/run-future-first-select-rust.mjs /path/to/attoc');
  const reg=JSON.parse(readFileSync(new URL('../contracts/future-first-select-v1.json',import.meta.url),'utf8'));
  const receipt=runCorpus(resolve(cli),reg);
  console.log(JSON.stringify(receipt,null,2));
  if(receipt.cases.some(r=>['positive_failed','negative_not_rejected'].includes(r.status))) process.exitCode=1;
}
