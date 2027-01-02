// Continued from atto-lang/atto-compilers-parity-testing@4f6b0a676e0fbb3aa385b68f5e59d12e2364b247, experiments/rir2/source-parity.mjs
// Run on Linux x86-64 with trusted checkout paths, Rust 1.90 and GNU binutils.
// node --jitless cannot instantiate WebAssembly. Run the JS worker separately.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Set RIR2_GCC_EMITTER to the compiled atto-source.gcc C++ filter.
const gcc=process.env.RIR2_GCC_EMITTER;
if(gcc!==undefined) assert.ok(gcc.length,'empty RIR2_GCC_EMITTER');
const args=process.argv.slice(2);
assert.ok(args.length===6 || args.length===7,'expected JS C RS RUST FORMAL SPEC [CRANELIFT_EMITTER]');
const [js,c,rs,rust,formal,spec,cranelift]=args.map(x=>resolve(x));
const {extract_rir2,transpile_to_worker}=await import(pathToFileURL(join(js,'src/transpile-worker.mjs')));
const load=code=>import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const {lowerRir2}=await import(pathToFileURL(join(js,'src/rir2-core.mjs')));
const dir=mkdtempSync(join(tmpdir(),'source-parity-'));
const run=(program,args,input)=>execFileSync(program,args,{cwd:dir,input});
const write=(file,data)=>writeFileSync(join(dir,file),data);
const read=file=>readFileSync(join(dir,file));
const checkers=join(formal,'experiments/rir1');
try {
  run('cc',['-std=c11',join(c,'experiments/rir2/emit.c'),'-o','emit-c']);
  run('cc',['-std=c11',join(checkers,'check-wasm2.c'),'-o','check-wasm']);
  for(const [root,name] of [[rs,'emit-wasm'],[rust,'emit-x86']])
    run('rustc',['--edition','2021',join(root,'experiments/rir2/emit.rs'),'-o',name]);
  const vectors=JSON.parse(readFileSync(join(spec,'proposals/rir2-vectors.json'),'utf8'));
  assert.equal(vectors.length,4);
  // Canonical explicit set with a fixed val source. No extension calls.
  const standard='pub fnc main(): int { let int x = 43; val int y = 1; set x <- x ^^ y; return x; }';
  const basic=extract_rir2(standard);
  const {compileProgramV2}=await import(pathToFileURL(join(js,'src/program-v2.mjs')));
  assert.equal((await load(compileProgramV2(standard))).main(),42n);
  assert.equal(basic.rir,'RIR2 64 02\nx0001\n');
  assert.deepEqual(Array.from(basic.initial,String),['43','1']);
  const plain=await load(transpile_to_worker(standard).module_source);
  const instance=await plain.create_tenant({tenant:'canonical',generation:1});
  assert.equal((await instance.on_message()).value,'42');
  vectors.push({source:basic.rir,inverse:'INV2 64 02\nx0001\n',input:['43','1'],output:['42','1']});
  // Separate experimental modular methods from ordinary checked arithmetic.
  const source=`fnc main(): int {
    let int a = 9223372036854775807;
    let int b = 1;
    set a <- a.wrapping_add(b);
    set b <- b ^^ a;
    set a <- a.wrapping_sub(b);
    return a;
  }`;
  const region=extract_rir2(source);
  assert.equal(region.rir,'RIR2 64 02\na0001\nx0100\ns0001\n');
  const worker=await load(transpile_to_worker(source).module_source);
  const tenant=await worker.create_tenant({tenant:'parity',generation:1});
  assert.equal((await tenant.on_message()).value,'-1');
  vectors.push({source:region.rir,inverse:'INV2 64 02\na0001\nx0100\ns0001\n',
    input:['9223372036854775807','1'],output:['18446744073709551615','9223372036854775809']});
  assert.deepEqual(Array.from(region.initial,String),vectors.at(-1).input);
  for(const v of vectors){
    const bytes=Buffer.from(v.source);
    const result=lowerRir2(bytes);
    assert.equal(result.certificate,v.inverse);
    const state=v.input.map(BigInt);
    const kernel=await load(result.module);
    kernel.forward(state);
    assert.deepEqual(state.map(String),v.output);
    kernel.inverse(state);
    assert.deepEqual(state.map(String),v.input);

    write('program',bytes);
    write('module.wasm',run('./emit-wasm',[],bytes));
    run('./check-wasm',['program','module.wasm']);
    const wasm=new WebAssembly.Instance(new WebAssembly.Module(read('module.wasm'))).exports;
    const words=values=>values.map(x=>String(BigInt.asUintN(64,x)));
    const after=wasm.forward(...state);
    assert.deepEqual(words(after),v.output);
    assert.deepEqual(words(wasm.inverse(...after)),v.input);

    write('native.s',run('./emit-x86',[],bytes));
    run('as',['--64','native.s','-o','native.o']);
    run('objcopy',['-j','.text','-O','binary','native.o','raw']);
    run('python3',[join(checkers,'check-rust-text.py'),'program','raw']);
    write('kernel.c',run('./emit-c',[],bytes));
    const init=values=>values.map(x=>'UINT64_C('+BigInt(x)+')').join(',');
    const targets=['native.o','kernel.c'];
    if(cranelift){
      write('cranelift.o',run(cranelift,[],bytes));
      targets.push('cranelift.o');
    }
    if(gcc){
      write('gcc.c',run(resolve(gcc),[],bytes));
      run('gcc',['-std=c11','-O2','-Wall','-Werror','-c','gcc.c','-o','gcc.o']);
      targets.push('gcc.o');
    }
    for(const target of targets){
      const native=target!=='kernel.c';
      const signature=native?'void STEP(uint64_t *);':'int STEP(uint64_t *,size_t);';
      const call=name=>native?name+'(r);':'if(!'+name+'(r,sizeof r/sizeof *r))return 2;';
      write('driver.c',`#include <stdint.h>
#include <string.h>
${signature.replace('STEP','rir2_forward')}
${signature.replace('STEP','rir2_inverse')}
int main(void){
  uint64_t r[]={${init(v.input)}}, initial[]={${init(v.input)}}, expected[]={${init(v.output)}};
  _Static_assert(sizeof r == sizeof expected,"arity");
  ${call('rir2_forward')}
  if(memcmp(r,expected,sizeof r))return 1;
  ${call('rir2_inverse')}
  return memcmp(r,initial,sizeof r)!=0;
}`);
      run('cc',['-std=c11','-O2','driver.c',target,'-o','driver']);
      run('./driver',[]);
    }
  }
  console.log('PASS 4 wire vectors + canonical XOR + experimental wrapping, JS/C11/Rust Wasm/Rust x86-64'+(cranelift?'/Cranelift':'')+(gcc?'/GCC':''));
} finally { rmSync(dir,{recursive:true,force:true}); }
