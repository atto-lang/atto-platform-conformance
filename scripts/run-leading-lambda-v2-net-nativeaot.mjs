// Build the exact checked-out Direct CIL compiler, then invoke its emitted
// statically linked NativeAOT guest in a fresh process per fixture. Never classify a
// compile rejection or unrelated exception as a checked runtime trap.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync,copyFileSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const [checkoutArg,head,tree]=process.argv.slice(2);
assert(checkoutArg&&/^[0-9a-f]{40}$/.test(head)&&/^[0-9a-f]{40}$/.test(tree),
  'usage: node scripts/run-leading-lambda-v2-net-nativeaot.mjs <checkout> <head> <tree>');
const checkout=resolve(checkoutArg), root=dirname(dirname(fileURLToPath(import.meta.url)));
const bytes=readFileSync(join(root,'fixtures/leading-lambda-result-heads-v2/manifest.json'));
const manifest=JSON.parse(bytes);
assert.equal(manifest.schema,'leading-lambda-result-heads-v2-extension');
const digest=b=>createHash('sha256').update(b).digest('hex');
const run=(exe,args,timeout=30000)=>{
  const r=spawnSync(exe,args,{cwd:checkout,encoding:'utf8',timeout,maxBuffer:4*1024*1024});
  assert.ifError(r.error);assert.equal(r.signal,null);return r;
};
const success=(exe,args,timeout)=>{
  const r=run(exe,args,timeout);assert.equal(r.status,0,r.stderr+'\n'+r.stdout);return r.stdout;
};
const git=(...args)=>success('git',args).trim();
const identity=()=>{
  assert.equal(git('rev-parse','HEAD'),head);assert.equal(git('write-tree'),tree);
  assert.equal(git('status','--porcelain'),'');
};
identity();
const project='compiler/Atto.Cil.Compiler/Atto.Cil.Compiler.csproj';
assert.equal(git('ls-files','--error-unmatch',project),project);
const scratch=mkdtempSync(join(tmpdir(),'atto-lambda-v2-net-'));
try {
  const build=join(scratch,'compiler');
  success('dotnet',['build',join(checkout,project),'-c','Release','-o',build],300000);
  const compiler=join(build,'Atto.Cil.Compiler.dll');
  const compilerSha256=digest(readFileSync(compiler));
  const rows=[];
  for(const pair of manifest.pairs) for(const fixture of pair.fixtures){
    assert.match(fixture.id,/^[a-z][a-z0-9-]*$/);
    const src=join(scratch,fixture.id+'.atto'),dll=join(scratch,fixture.id+'.dll');
    writeFileSync(src,fixture.source);
    const compilation=run('dotnet',[compiler,src,dll]);
    let observed;
    if(compilation.status===2){
      assert(!existsSync(dll),'compiler published rejected guest');
      assert.equal(compilation.stdout,'');
      assert.match(compilation.stderr,/^E_[A-Z0-9_]+:/);
      observed={compile:'reject',diagnostic:compilation.stderr.trim(),guest_artifact:false};
    }else{
      assert.equal(compilation.status,0,compilation.stderr);
      assert(existsSync(dll),'missing guest');
      const artifactSha256=digest(readFileSync(dll));
      const host=join(scratch,fixture.id+'-host'),out=join(host,'out'),isolated=join(host,'isolated');
      mkdirSync(host);mkdirSync(isolated);
      writeFileSync(join(host,'AttoGuest.dll'),readFileSync(dll));
      writeFileSync(join(host,'Host.csproj'),'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework><PublishAot>true</PublishAot><TreatWarningsAsErrors>true</TreatWarningsAsErrors><InvariantGlobalization>true</InvariantGlobalization></PropertyGroup><ItemGroup><Reference Include="AttoGuest"><HintPath>AttoGuest.dll</HintPath><Private>true</Private></Reference></ItemGroup></Project>');
      writeFileSync(join(host,'Program.cs'),[
        'using System;',
        'using System.Globalization;',
        'try { long value=AttoGenerated.Functions.main(); Console.WriteLine(value.ToString(CultureInfo.InvariantCulture)); return 0; }',
        'catch(OverflowException) { Console.Error.WriteLine("ATTO_CHECKED_I64_OVERFLOW"); return 70; }'
      ].join('\n'));
      success('dotnet',['publish',join(host,'Host.csproj'),'-c','Release','-r','linux-x64','-o',out],300000);
      assert(!existsSync(join(out,'Host.dll'))&&!existsSync(join(out,'Host.runtimeconfig.json')));
      const executable=join(isolated,'Host');
      copyFileSync(join(out,'Host'),executable);
      chmodSync(executable,0o755);
      const nativeSha256=digest(readFileSync(executable));
      assert.match(success('readelf',['-h',executable]),/ELF64/);
      const guest=spawnSync(executable,[],{cwd:isolated,encoding:'utf8',timeout:10000});
      assert.ifError(guest.error);assert.equal(guest.signal,null);
      console.log('V2_NATIVE_EXECUTED '+fixture.id+' '+nativeSha256);
      if(guest.status===70){
        assert.equal(guest.stdout,'');
        assert.equal(guest.stderr.trim(),'ATTO_CHECKED_I64_OVERFLOW');
        observed={compile:'accept',outcome:'trap',reason:'checked-i64-overflow',artifactSha256,nativeSha256};
      }else{
        assert.equal(guest.status,0,guest.stderr);
        assert.equal(guest.stderr,'');
        const value=guest.stdout.trim();
        assert.match(value,/^-?(0|[1-9][0-9]*)$/);
        const n=BigInt(value);assert(n>=-(1n<<63n)&&n<=(1n<<63n)-1n);
        observed={compile:'accept',outcome:'return',value,artifactSha256,nativeSha256};
      }
    }
    const matches=Object.entries(pair.expected).every(([k,v])=>observed[k]===v);
    rows.push({id:fixture.id,sourceSha256:digest(fixture.source),expected:pair.expected,observed,matches});
  }
  identity();
  console.log(JSON.stringify({schema:'leading-lambda-result-heads-v2-net-nativeaot-receipt',head,tree,compilerSha256,manifestSha256:digest(bytes),route:'Direct CIL static NativeAOT guest',rows,matches:rows.filter(r=>r.matches).length}));
  if(rows.some(r=>!r.matches))process.exitCode=1;
}finally{rmSync(scratch,{recursive:true,force:true});}
