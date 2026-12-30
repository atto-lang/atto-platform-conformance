import {cases} from './cases.mjs';
import {fileURLToPath} from 'node:url';
const generator=fileURLToPath(new URL('../callable-virtual-v1/',import.meta.url));
const suite=process.argv[4]??'scalar';
if(process.argv.length>5||!['scalar','virtual'].includes(suite))throw Error('expected scalar or virtual');
if(suite==='virtual'){
  const programs=JSON.parse(execFileSync('python3',['-c',`
import check, json, hashlib
generated={c['id']:s for gen in (check.programs,check.callbacks) for c,s in gen()}
rows=[]
for case in check.validate(check.ROOT):
    name=case['id']
    source=generated[name] if name in generated else (check.ROOT/(name+'.atto')).read_bytes()
    check.require(hashlib.sha256(source).hexdigest()==case['sha256'],name)
    rows.append(dict(id=name,source=source.decode(),value=case.get('exit')))
print(json.dumps(rows))
`],{cwd:generator,encoding:'utf8'}));
  if(programs.length!==356||programs.filter(c=>c.value===null).length!==40)throw Error('incomplete virtual corpus');
  cases.splice(0,cases.length,...programs);
}else{
const matrix=JSON.parse(execFileSync('python3',['-c',
  'from slot_matrix import programs;import json;print(json.dumps([dict(id=c["id"],source=s.decode(),value=c["exit"]) for c,s in programs()]))'
],{cwd:generator,encoding:'utf8'}));
if(matrix.length!==228||cases.length!==36)throw Error('incomplete corpus');
cases.push(...matrix);
}
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {spawnSync,execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [target,path]=process.argv.slice(2);
if(!path||!['js','rust','rust-opt'].includes(target))throw Error('expected js PROGRAM-V2.MJS or rust[-opt] ATTOC-RUST');
const compiler=target==='js'?await import(pathToFileURL(resolve(path))):null;
async function execute(source){
  if(compiler){
    let code;
    try{code=compiler.compileProgramV2(source);}
    catch(e){if(e instanceof compiler.ProgramCompileError)return null;throw e;}
    const module=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
    return module.main();
  }
  const dir=mkdtempSync(join(tmpdir(),'atto-call-'));
  try{
    const input=join(dir,'input.atto'),output=join(dir,'guest');
    writeFileSync(input,source);
    const flags=target==='rust-opt'?['--optimize']:[];
    const c=spawnSync(resolve(path),['compile',...flags,input,'-o',output],{timeout:60000,encoding:'utf8'});
    if(c.error||c.signal)throw c.error??Error(c.signal);
    if(c.status===2&&!c.stdout&&/^E_(SYNTAX|UNKNOWN_NAME|DUPLICATE_BINDING|UNSUPPORTED)\n$/.test(c.stderr))return null;
    if(c.status!==0||c.stderr||c.stdout)throw Error('compiler failure '+c.stderr);
    const guest=spawnSync(output,[],{timeout:30000});
    if(guest.error||guest.status!==0||guest.stderr.length||guest.stdout.length!==8)throw Error('invalid guest execution');
    return guest.stdout.readBigInt64LE();
  }finally{rmSync(dir,{recursive:true,force:true});}
}
let passed=0;
for(const {id,source,value} of cases){
  try{
    const got=await execute(source);
    if(got!==(value===null?null:BigInt(value)))throw Error('unexpected result '+got);
    passed++;
  }catch(e){console.error(id,e.message);process.exitCode=1;}
}
console.log(target,suite,passed,'/',cases.length);
